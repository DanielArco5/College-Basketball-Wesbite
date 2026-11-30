import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * next/link with prefetching off. Use this one everywhere on the site.
 *
 * Next normally fetches a small file for every link it can see, so the
 * next page opens instantly. The published site doesn't carry those files
 * (scripts/trim-export.ts removes them to fit the host's file limit), so
 * each prefetch would be a wasted request for something that isn't there.
 * Clicking a link still swaps the page in place; it just loads on click.
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
