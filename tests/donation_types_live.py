"""Read-only check against actual API rows and a local or deployed frontend."""
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlencode, urlparse
import json
import sys
import urllib.request
from playwright.sync_api import sync_playwright, expect
from hm_label_integration import ARTIFACTS, CHROME, server


def check(base):
    season, round_name = '시즌1', 'HM레이블 직급전'
    api = 'https://asg-b2.onrender.com/supabase-data-rable?'
    body = json.load(urllib.request.urlopen(api + urlencode({'season':season,'round':round_name}), timeout=120))
    assert body['success'] and body['count'] == len(body['data'])
    rows = body['data']
    results, errors = [], []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME, headless=True)
        context = browser.new_context(viewport={'width':390,'height':900}, timezone_id='Asia/Seoul')
        def guard(route):
            if route.request.method not in ('GET','HEAD'):
                return route.abort()
            if urlparse(route.request.url).hostname == 'hm-label.test.invalid':
                return route.continue_(url=route.request.url.replace('https://hm-label.test.invalid', 'https://asg-b2.onrender.com'))
            return route.continue_()
        context.route('**/*', guard)
        page = context.new_page()
        page.set_default_timeout(120000)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(base + '/season/1')
        page.get_by_label('회차', exact=True).select_option(round_name)
        for member in sorted(set(row['streamer'].strip() for row in rows)):
            page.get_by_label('멤버', exact=True).select_option(member)
            selected = sorted([r for r in rows if r['streamer'].strip() == member], key=lambda r:r['time'], reverse=True)
            game = sum(r['amount'] for r in selected)
            contribution = sum(abs(r['amount']) for r in selected)
            expect(page.locator('.selected-banner')).to_contain_text(f'점수 {game:,}점')
            expect(page.locator('.selected-banner')).to_contain_text(f'기여도 {contribution:,}점')
            donor_count = len(set((r['nickname'] or '(닉네임 없음)', r['user_id'] or '') for r in selected))
            expect(page.locator('.mini-stats').first).to_contain_text(f'후원자{donor_count}명')
            expect(page.locator('.mini-stats').first).to_contain_text(f'후원 건수{len(selected)}건')
            totals = {}
            for index, kind in enumerate(['계좌후원','투네이션','펀네이션']):
                donors = defaultdict(int)
                for row in selected:
                    if row['type'] == kind:
                        donors[(row['nickname'] or '(닉네임 없음)',row['user_id'] or '')] += row['amount']
                total = sum(donors.values())
                totals[kind] = total
                panel = page.locator('.donation-type-panel').nth(index)
                expect(panel.locator('tfoot td').last).to_have_text(f'{total:,}원')
                expect(panel.locator('.donation-type-badges strong')).to_have_text(f'합계 {total:,}원')
                expect(panel.locator('.donation-type-badges')).to_contain_text(f'후원자 {len(donors)}명')
                expect(page.locator('.donation-type-stats article strong').nth(index)).to_have_text(f'{total:,}원')
                expected_donors = sorted(donors.items(),key=lambda pair:-pair[1])
                for donor_index, ((name,_), amount) in enumerate(expected_donors):
                    tr = panel.locator('tbody tr').nth(donor_index)
                    expect(tr.locator('td').nth(1)).to_have_text(name)
                    expect(tr.locator('td').nth(2)).to_have_text(f'{amount:,}원')
            results.append(dict(member=member,count=len(selected),game=game,contribution=contribution,donors=donor_count,totals=totals))
        page.get_by_label('멤버', exact=True).select_option('박서루')
        page.screenshot(path=str(ARTIFACTS/'donation-types-live-390.png'),full_page=True)
        browser.close()
    assert not errors, errors
    (ARTIFACTS/'donation-types-live-results.json').write_text(json.dumps({'base':base,'sourceCount':len(rows),'results':results,'pageErrors':errors},ensure_ascii=False,indent=2),encoding='utf-8')
    print(f'PASS actual API: {len(rows)} rows, all {len(results)} members, exact donor rankings/totals and existing scores, no DB writes')


if __name__ == '__main__':
    ARTIFACTS.mkdir(exist_ok=True)
    if hasattr(sys.stdout,'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    if len(sys.argv)>1:
        check(sys.argv[1].rstrip('/'))
    else:
        with server() as base:
            check(base)
