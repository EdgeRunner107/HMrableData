import React from 'react';
import { Heart, Landmark, Play } from 'lucide-react';
import { formatDonationAmount } from '../donationTypes';

const icons = { 계좌후원: Landmark, 투네이션: Play, 펀네이션: Heart };

export function DonationTypeStats({ summaries }) {
  return (
    <section className="mini-stats donation-type-stats" aria-label="후원 유형별 통계">
      {summaries.map(summary => {
        const Icon = icons[summary.type];
        return (
          <article key={summary.type}>
            <div className="mini-icon"><Icon size={17} aria-hidden="true" /></div>
            <span>{summary.type}</span>
            <strong>{formatDonationAmount(summary.total)}</strong>
          </article>
        );
      })}
    </section>
  );
}

export function DonationTypeLists({ summaries }) {
  return (
    <div className="donation-type-lists">
      {summaries.map((summary, index) => {
        const Icon = icons[summary.type];
        const titleId = `donation-type-title-${index}`;
        return (
          <section className="donation-type-panel" key={summary.type} aria-labelledby={titleId}>
            <header className="donation-type-heading">
              <div className="donation-type-title">
                <div className="mini-icon"><Icon size={17} aria-hidden="true" /></div>
                <h2 id={titleId}>{summary.type} 후원자 목록</h2>
              </div>
              <div className="donation-type-badges">
                <span>후원자 {summary.donorCount.toLocaleString('ko-KR')}명</span>
                <strong>합계 {formatDonationAmount(summary.total)}</strong>
              </div>
            </header>
            <div className="table-wrap">
              <table className="excel-table donation-type-table" aria-labelledby={titleId}>
                <colgroup><col className="donation-type-rank" /><col /><col className="donation-type-amount" /></colgroup>
                <thead><tr><th scope="col">순위</th><th scope="col">닉네임</th><th scope="col" className="number-cell">후원금액</th></tr></thead>
                <tbody>
                  {summary.donors.length === 0 ? (
                    <tr><td colSpan="3" className="empty-table">해당 후원 내역이 없습니다.</td></tr>
                  ) : summary.donors.map((donor, donorIndex) => (
                    <tr key={donor.key}>
                      <td className="rank-cell">{donorIndex + 1}</td>
                      <td><strong className="table-name">{donor.nickname}</strong></td>
                      <td className="number-cell score-cell">{formatDonationAmount(donor.total)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan="2">합계</td><td className="number-cell">{formatDonationAmount(summary.total)}</td></tr></tfoot>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
