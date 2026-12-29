export type CalendarSubscriptionFilters = Readonly<{
  fileState?: "reported" | "none" | "unknown";
  eventKind?:
    "episode" | "movie-release" | "theatricalOn" | "digitalOn" | "physicalOn";
  monitoring?: "monitored" | "unmonitored" | "unknown";
}>;
export type CalendarSubscriptionBinding = Readonly<{
  source: string;
  revision: string;
}>;
export type CalendarSubscriptionMetadata = Readonly<{
  id: string;
  sonarr: CalendarSubscriptionBinding;
  radarr: CalendarSubscriptionBinding;
  horizon: 30 | 90 | 180 | 365;
  includeUnmonitored: boolean;
  filters: CalendarSubscriptionFilters;
  expiresAtMs: number;
}>;
export type CalendarSubscriptionAuthorization =
  | { sessionDigest: Uint8Array; authorize?: never; authorizeRead?: never }
  | {
      sessionDigest?: never;
      authorizeRead?: never;
      authorize: (
        actor: string,
        sonarr: CalendarSubscriptionBinding,
        radarr: CalendarSubscriptionBinding,
      ) => Uint8Array | null;
    }
  | {
      sessionDigest?: never;
      authorize?: never;
      authorizeRead: (
        actor: string,
        sonarr: CalendarSubscriptionBinding,
        radarr: CalendarSubscriptionBinding,
      ) => boolean;
    };
export type CalendarSubscriptionResult =
  | { state: "invalid" | "denied" | "unavailable" | "capacity" }
  | { state: "created" | "rotated"; subscription: CalendarSubscriptionMetadata }
  | { state: "revoked" }
  | { state: "listed"; subscriptions: readonly CalendarSubscriptionMetadata[] }
  | {
      state: "resolved";
      asOfMs: number;
      owner: string;
      subscription: CalendarSubscriptionMetadata;
    };
