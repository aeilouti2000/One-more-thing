import { createContext, useContext, type ReactNode } from "react";
import { RefreshControl, View, type RefreshControlProps } from "react-native";
import { spacing } from "@/constants/theme";

/**
 * The pinned page header (phones).
 *
 * The page shell (`Screen`) takes the page's `ScreenHeader` out of the
 * scrolling content and keeps it at the top of the screen, so it is always
 * there while the page scrolls. Two ways:
 *  - "band": the header as it is (its band in the light and dark themes,
 *    bare on the backdrop in the glass theme) sits above the scrolling page,
 *    which starts under it.
 *  - "glass": glass theme with liquid glass. The header is a pane of glass
 *    over the page, and the page slides behind it.
 *
 * Where the shell pins nothing (the unfolded layout, a page that opted out)
 * nothing here does anything and the header stays where the page put it.
 */
export type PinnedHeaderMode = "band" | "glass";

/** How the shell has pinned this header; it lays itself out for that. Null: not pinned. */
const PinnedHeaderContext = createContext<PinnedHeaderMode | null>(null);

/** What a page with its own list needs to know about the header pinned above it. */
export type PinnedHeaderRoom = {
  /** Space to leave at the top of the list before its first content, in dp. */
  space: number;
  /** Where the pull-to-refresh spinner starts, when it must clear a header over the list. */
  refreshOffset: number | undefined;
};

/** Null: nothing is pinned on this page. */
const PinnedHeaderRoomContext = createContext<PinnedHeaderRoom | null>(null);

export const PinnedHeaderProvider = PinnedHeaderContext.Provider;
export const PinnedHeaderRoomProvider = PinnedHeaderRoomContext.Provider;

export function usePinnedHeaderMode() {
  return useContext(PinnedHeaderContext);
}

/**
 * For a page that puts its header inside its own list (`Screen virtualized`)
 * and hands the same header to `Screen pinnedHeader`. Wrap the header in the
 * list with this: where the shell pins it, this leaves the room for it;
 * everywhere else it is the header, as before.
 */
export function PinnedHeaderSlot({ children }: { children: ReactNode }) {
  const room = useContext(PinnedHeaderRoomContext);
  if (room === null) return children;
  // Like the header it stands in for, it starts above the list's top padding.
  return <View style={{ height: room.space, marginTop: -spacing.sm }} />;
}

/**
 * A RefreshControl for such a page's own list: under a header that lies over
 * the list, the spinner starts below it instead of behind it.
 */
export function PageRefreshControl(props: RefreshControlProps) {
  const room = useContext(PinnedHeaderRoomContext);
  return (
    <RefreshControl
      {...props}
      progressViewOffset={room?.refreshOffset ?? props.progressViewOffset}
    />
  );
}
