"""Contribution UI regression checks, with all API traffic mocked (no DB writes)."""
import json
import sys
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect
from hm_label_integration import ARTIFACTS, CHROME, server


def fixture(season, mode):
    rows = []
    for round_index, round_name in enumerate(['HM레이블 직급전', 'HM레이블 1회차']):
        for member in ['멤버 A', '멤버 B', '빈 내역']:
            factor = int(season[-1]) * (round_index + 1) * (2 if member == '멤버 B' else 1)
            for i in range(105):
                additional = (1000 if i % 2 == 0 else -100) * factor if member != '빈 내역' else 0
                if mode == 'bigint' and member != '빈 내역':
                    additional = '9223372036854775807' if i % 2 == 0 else '-9223372036854775808'
                if mode == 'negative' and member != '빈 내역':
                    additional = -100 * factor
                rows.append(dict(id=len(rows)+1, team='C팀', season=season, round=round_name, streamer=member,
                                 type=['계좌후원', '투네이션', '펀네이션'][i % 3], amount=-10 if i % 2 else 100,
                                 nickname='반복 닉네임', user_id=f'id-{i}', chat=f'응원 {i}',
                                 time=f'2026-11-29 20:{i//60:02}:{i%60:02}', additional_amount=additional))
            # Missing and zero values do not enter additional details, but remain in old statistics.
            for value in [None, 0]:
                rows.append(dict(rows[-1], id=len(rows)+1, additional_amount=value))
    return rows


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    state = {'mode': 'normal'}
    errors, requests = [], []
    with sync_playwright() as pw, server() as base:
        browser = pw.chromium.launch(executable_path=CHROME, headless=True)
        context = browser.new_context(viewport={'width': 390, 'height': 900}, timezone_id='Asia/Seoul')

        def intercept(route):
            parsed = urlparse(route.request.url)
            if parsed.hostname in ('127.0.0.1', 'localhost'):
                return route.continue_()
            assert route.request.method == 'GET'
            assert parsed.path in ('/supabase-data-rable', '/top200-rable')
            query = {k: v[0] for k, v in parse_qs(parsed.query).items()}
            requests.append(query)
            rows = fixture(query['season'], state['mode'])
            if query.get('round'):
                rows = [row for row in rows if row['round'] == query['round']]
            if parsed.path == '/top200-rable':
                rows = []
            route.fulfill(json={'success': True, 'count': len(rows), 'data': rows}, headers={'Access-Control-Allow-Origin': '*'})

        context.route('**/*', intercept)
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(15000)

        def select(season=1, round_name='HM레이블 직급전', member='멤버 A'):
            page.goto(base + f'/season/{season}')
            page.get_by_label('회차', exact=True).select_option(round_name)
            page.get_by_label('멤버', exact=True).select_option(member)
            expect(page.locator('.additional-contribution-stat')).to_be_visible()

        def verify(factor, empty=False):
            total = 47800 * factor if not empty else 0
            expect(page.locator('.member-scores span')).to_have_count(3)
            expect(page.locator('.member-scores span').nth(0)).to_have_text('게임점수 4,980점')
            expect(page.locator('.member-scores span').nth(1)).to_have_text('기여도점수 6,020점')
            expect(page.locator('.member-scores span').nth(2)).to_have_text(f'묻포함기여도 {6020+total:,}점')
            expect(page.locator('.additional-contribution-stat strong')).to_have_text(f'{total:,}점')
            expect(page.locator('.additional-contribution-details .section-title p')).to_have_text(
                f'{"빈 내역" if empty else page.get_by_label("멤버", exact=True).input_value()}가 받은 전체 {0 if empty else 105}건')
            expect(page.locator('.additional-contribution-table tfoot td').last).to_have_text(f'{total:,}점')
            expect(page.locator('.detail-table tfoot')).to_contain_text('107건')
            if empty:
                expect(page.get_by_text('묻기여도 내역이 없습니다', exact=True)).to_be_visible()
            else:
                expect(page.locator('.additional-contribution-table tbody tr')).to_have_count(100)
                expect(page.locator('.additional-contribution-table tbody tr').first.locator('td').nth(2)).to_have_text('id-104')
                expect(page.locator('.additional-contribution-table tbody tr').nth(3).locator('td').last).to_have_text(f'{-100*factor:,}점')

        select()
        verify(1)
        assert page.locator('.additional-contribution-table thead th').all_text_contents() == ['No.', '닉네임', '아이디', '채팅', '묻기여도']
        original_cards = page.locator('.donation-type-stats').inner_text()
        page.get_by_label('후원자 검색', exact=True).fill('없는 이름')
        verify(1)
        assert page.locator('.donation-type-stats').inner_text() == original_cards
        pager = page.get_by_role('navigation', name='묻상세내역 페이지', exact=True)
        pager.get_by_role('button', name='다음', exact=True).click()
        expect(page.locator('.additional-contribution-table tbody tr')).to_have_count(5)
        expect(page.locator('.additional-contribution-table tbody tr').first.locator('td').first).to_have_text('101')
        expect(page.locator('.additional-contribution-table tfoot')).to_contain_text('47,800점')
        page.get_by_role('navigation', name='상세 내역 페이지', exact=True).get_by_role('button', name='다음', exact=True).click()
        expect(page.locator('.additional-contribution-stat')).to_contain_text('47,800점')
        page.get_by_label('멤버', exact=True).select_option('멤버 B')
        verify(2)
        page.get_by_label('회차', exact=True).select_option('HM레이블 1회차')
        page.get_by_label('멤버', exact=True).select_option('멤버 B')
        verify(4)
        select(2)
        verify(2)
        page.get_by_label('멤버', exact=True).select_option('빈 내역')
        verify(0, empty=True)
        print('PASS member/season/round scope, signed totals, repeated nicknames, empty state and independent pagination')

        for mode in ['normal', 'bigint', 'negative']:
            state['mode'] = mode
            select()
            if mode == 'bigint':
                total = 53 * 9223372036854775807 - 52 * 9223372036854775808
                expect(page.locator('.additional-contribution-stat strong')).to_have_text(f'{total:,}점')
                expect(page.locator('.member-scores span').last).to_have_text(f'묻포함기여도 {6020+total:,}점')
            if mode == 'negative':
                expect(page.locator('.additional-contribution-stat strong')).to_have_text('-10,500점')
                expect(page.locator('.member-scores span').last).to_have_text('묻포함기여도 -4,480점')
            for width in [320, 360, 390, 430, 768, 1440]:
                page.set_viewport_size({'width': width, 'height': 900})
                assert page.evaluate('''() => {
                  const banner = document.querySelector('.selected-banner').getBoundingClientRect();
                  return document.documentElement.scrollWidth <= innerWidth + 1 &&
                    [...document.querySelectorAll('.member-scores span,.additional-contribution-stat strong')].every(el =>
                      el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= banner.right + 1);
                }'''), (mode, width)
                if width in [320, 390, 1440]:
                    page.locator('.selected-banner').screenshot(path=str(ARTIFACTS / f'additional-{mode}-scores-{width}.png'))
                    page.locator('.additional-contribution-stat').screenshot(path=str(ARTIFACTS / f'additional-{mode}-card-{width}.png'))
        print('PASS 320/360/390/430/768/1440px, large signed bigint totals, three score lines without clipping')
        browser.close()
    assert not errors, errors
    (ARTIFACTS / 'additional-results.json').write_text(json.dumps({'requests': requests, 'errors': errors}, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
