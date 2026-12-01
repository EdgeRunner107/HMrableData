"""Platform breakdown QA: mocked GETs only; never write to production data."""
import json
import sys
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect
from hm_label_integration import ARTIFACTS, CHROME, server

TYPES = ['계좌후원', '투네이션', '펀네이션']


def fixture(season):
    rows = []
    for round_index, round_name in enumerate(['HM레이블 직급전', 'HM레이블 1회차']):
        for member in ['멤버 A', '멤버 B', '빈 유형']:
            entries = [('후원', 1, '미분류', 'unknown')] if member == '빈 유형' else [
                ('계좌후원', 100000, '반복 후원자', 'same'), (' 계좌 후원 ', 50000, '반복 후원자', 'same'),
                ('계좌후원', -10000, '반복 후원자', 'same'), ('계좌후원', 300000, '상위 후원자', 'top'),
                ('계좌후원', 500, '반복 후원자', 'different'), ('투네이션', 30000, '반복 후원자', 'same'),
                ('펀네이션', 20000, '다른 후원자', 'other'), ('미분류', 111, '미분류', 'unknown')]
            factor = int(season[-1]) * (round_index + 1) * (2 if member == '멤버 B' else 1)
            for kind, amount, nickname, user_id in entries:
                rows.append(dict(id=len(rows)+1, team='C팀', season=season, round=round_name, streamer=member,
                                 type=kind, amount=amount*factor, nickname=nickname, user_id=user_id,
                                 time='2026-11-29 20:00:00', chat=''))
    return rows


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    ARTIFACTS.mkdir(exist_ok=True)
    state = {'mode': 'normal'}
    requests, errors, console_errors = [], [], []
    with sync_playwright() as pw, server() as base:
        browser = pw.chromium.launch(executable_path=CHROME, headless=True)
        context = browser.new_context(viewport={'width': 390, 'height': 900}, timezone_id='Asia/Seoul')

        def guard(route):
            parsed = urlparse(route.request.url)
            if parsed.hostname in ('localhost', '127.0.0.1'):
                return route.continue_()
            assert route.request.method == 'GET'
            assert parsed.path == '/supabase-data-rable'
            query = {k: v[0] for k, v in parse_qs(parsed.query).items()}
            requests.append(query)
            rows = fixture(query['season'])
            if state['mode'] == 'large':
                rows = [dict(rows[0], id=i+1, nickname=f'후원자 {i%13}', user_id=f'id{i%13}',
                             type=TYPES[i%3], amount=-100 if i%5 == 0 else 200) for i in range(10005)]
            if state['mode'] == 'bigint':
                rows = [dict(rows[0], type=t, id=i+1, nickname='긴닉네임'*20, amount='9223372036854775807') for i,t in enumerate(TYPES)]
            if query.get('round'):
                rows = [r for r in rows if r['round'] == query['round']]
            route.fulfill(json={'success': True, 'count': len(rows), 'data': rows}, headers={'Access-Control-Allow-Origin': '*'})

        context.route('**/*', guard)
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('console', lambda msg: console_errors.append(msg.text) if msg.type == 'error' else None)
        page.set_default_timeout(15000)

        def select(season=1, round_name='HM레이블 직급전', member='멤버 A'):
            page.goto(base + f'/season/{season}')
            page.get_by_label('회차', exact=True).select_option(round_name)
            page.get_by_label('멤버', exact=True).select_option(member)
            expect(page.locator('.donation-type-panel')).to_have_count(3)

        def verify(factor):
            expected = [440500, 30000, 20000]
            for index, total in enumerate(expected):
                value = f'{total*factor:,}원'
                expect(page.locator('.donation-type-stats article strong').nth(index)).to_have_text(value)
                panel = page.locator('.donation-type-panel').nth(index)
                expect(panel.locator('tfoot td').last).to_have_text(value)
                expect(panel.locator('.donation-type-badges strong')).to_have_text(f'합계 {value}')
            expect(page.locator('.donation-type-panel').first.locator('tbody tr')).to_have_count(3)
            expect(page.locator('.donation-type-panel').first.locator('tbody tr').nth(1).locator('td').last).to_have_text(f'{140000*factor:,}원')

        select()
        verify(1)
        expect(page.locator('.selected-banner')).to_contain_text('490,611점')
        expect(page.locator('.selected-banner')).to_contain_text('510,611점')
        expect(page.locator('.mini-stats').first).to_contain_text('후원자5명')
        expect(page.locator('.mini-stats').first).to_contain_text('후원 건수8건')
        expect(page.locator('.donor-table tbody tr').first.locator('td').nth(2)).to_have_text('300,000점')
        expect(page.locator('.donor-table tbody tr').first.locator('td').nth(3)).to_have_text('300,000점')
        before = len(requests)
        page.get_by_label('후원자 검색', exact=True).fill('미분류')
        expect(page.locator('.donor-table tbody tr')).to_have_count(1)
        verify(1)
        page.get_by_label('후원자 검색', exact=True).fill('')
        assert len(requests) == before, 'Search or type summaries made additional API calls'
        page.get_by_label('멤버', exact=True).select_option('멤버 B')
        verify(2)
        assert len(requests) == before, 'Changing member should reuse loaded round data'
        page.get_by_label('회차', exact=True).select_option('HM레이블 1회차')
        page.get_by_label('멤버', exact=True).select_option('멤버 B')
        verify(4)
        select(2)
        verify(2)
        page.get_by_label('멤버', exact=True).select_option('빈 유형')
        for panel in page.locator('.donation-type-panel').all():
            expect(panel).to_contain_text('후원자 0명')
            expect(panel).to_contain_text('해당 후원 내역이 없습니다.')
            expect(panel.locator('tfoot td').last).to_have_text('0원')
        print('PASS shared summaries, signed values, duplicate identity, search isolation, all scope changes and empty types', flush=True)

        state['mode'] = 'large'
        select()
        expected = [0,0,0]
        for i in range(10005):
            expected[i%3] += -100 if i%5 == 0 else 200
        for i, total in enumerate(expected):
            expect(page.locator('.donation-type-stats article strong').nth(i)).to_have_text(f'{total:,}원')
            expect(page.locator('.donation-type-panel').nth(i).locator('tbody tr')).to_have_count(13)
        print('PASS 10,005 source rows aggregated across display pages', flush=True)

        for mode in ['normal', 'bigint']:
            state['mode'] = mode
            select()
            for width in [320,375,390,430]:
                page.set_viewport_size({'width':width,'height':900})
                try:
                    page.wait_for_function('document.documentElement.scrollWidth <= innerWidth + 1', timeout=3000)
                except Exception:
                    print(mode, width, page.evaluate('''() => [...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,20).map(el=>({tag:el.tagName,cls:el.className,width:el.getBoundingClientRect().width,right:el.getBoundingClientRect().right,text:el.innerText?.slice(0,60)}))'''), flush=True)
                    page.screenshot(path=str(ARTIFACTS/'donation-types-overflow.png'), full_page=True)
                    raise
                assert page.evaluate('''() => {
                  const cards=[...document.querySelectorAll('.donation-type-stats article')];
                  if(!cards.every(c=>Math.abs(c.getBoundingClientRect().top-cards[0].getBoundingClientRect().top)<1))return false;
                  const panels=[...document.querySelectorAll('.donation-type-panel')];
                  if(!panels.every((p,i)=>!i||p.getBoundingClientRect().top>=panels[i-1].getBoundingClientRect().bottom))return false;
                  return [...document.querySelectorAll('.donation-type-stats strong,.donation-type-panel .table-wrap,.donation-type-table td,.donation-type-badges>*')]
                    .every(el=>el.scrollWidth<=el.clientWidth+1);
                }'''), f'Clipped content at {width}px ({mode})'
                if mode == 'normal':
                    positions = page.evaluate('''() => ['.mini-stats','.donation-type-stats','.donor-table','.donation-type-lists','.detail-table'].map(s=>document.querySelector(s).getBoundingClientRect().top)''')
                    assert positions == sorted(positions)
                page.screenshot(path=str(ARTIFACTS/f'donation-types-{mode}-{width}.png'), full_page=True)
        print('PASS 320/375/390/430px: three cards in one row, stacked lists, no clipping including bigint and long nickname', flush=True)
        browser.close()
    assert not errors, errors
    assert not console_errors, console_errors
    (ARTIFACTS/'donation-types-results.json').write_text(json.dumps({'requests': requests, 'pageErrors': errors, 'consoleErrors': console_errors, 'widths':[320,375,390,430]}, ensure_ascii=False, indent=2), encoding='utf-8')
    print('PASS no browser console/page errors; no real DB writes')


if __name__ == '__main__':
    main()
