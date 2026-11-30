/**
 * The pagination footer under the long lists (v2.2.27, P1): "Showing 50 of
 * 1,027 medicines." + a "Show more" button while more matches remain. The
 * count is the FULL match count — search matches everything, only the
 * render is capped — so the user always knows how much more there is.
 */
export default function ALGPageFooter({ paged, noun }: {
  paged: { shown: readonly unknown[]; total: number; hasMore: boolean; showMore: () => void };
  noun: string;
}) {
  return (
    <div className="alg-show-more">
      <p className="alg-sub">Showing {paged.shown.length} of {paged.total} {noun}.</p>
      {paged.hasMore && <button className="alg-btn alg-ghost" onClick={paged.showMore}>Show more</button>}
    </div>
  );
}
