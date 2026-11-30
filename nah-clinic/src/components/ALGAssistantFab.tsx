import ALGIcon from './ALGIcons';

/**
 * The floating Aria button (v2.2.37; v2.2.38 showed Aria's portrait;
 * v2.2.39 is back to the white sparkle on dark green — the portrait
 * "didn't look right" on his phone, 2026-11-17): a circular button,
 * fixed at the bottom-right of every screen — above the bottom nav on
 * mobile, bottom-right on desktop. It replaces the inline smart-fill
 * box the visit form used to carry (v2.2.36): tapping it opens Aria's
 * chat page, with the open visit as context when tapped from a visit
 * form. The shell (ALGApp) owns the tap handler and hides the button
 * on the chat page itself — a button that opens the page you are
 * already on would only cover the chat input.
 */
export default function ALGAssistantFab({ onClick }: { onClick: () => void }) {
  return (
    <button className="alg-assistant-fab" onClick={onClick} aria-label="Open Aria" title="Aria">
      <ALGIcon name="sparkle" size={26} filled />
    </button>
  );
}
