import SiteNav from "./SiteNav";
import "./site-chrome.css";

/**
 * The nav above every page. Living in the root layout is what makes the
 * shot charts, the ratings and the home page read as one site rather
 * than three tools sharing a palette.
 */
export default function SiteChrome() {
  return <SiteNav />;
}
