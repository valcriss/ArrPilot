import type {
  DemoSeriesBatchItem,
  DemoSeriesBatchReview,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import { fetchDemoSeriesBatchReview } from "./demo-series-client";
import { demoSeriesReviewStateMessage } from "./demo-series-settings-form";
import type { Copy, Message } from "./i18n";

export function DemoSeriesBatchPanel({
  t,
  items,
  feedback,
  onRemove,
}: {
  t: Copy;
  items: readonly DemoSeriesBatchItem[];
  feedback: Message | undefined;
  onRemove: (index: number) => void;
}) {
  type Request = { items: readonly DemoSeriesBatchItem[] };
  const [submitted, setSubmitted] = useState<Request>();
  const [receipt, setReceipt] = useState<{
    request: Request;
    result: DemoSeriesBatchReview | null;
  }>();
  const active = submitted?.items === items ? submitted : undefined;
  const settled =
    active !== undefined && receipt?.request === active ? receipt : undefined;
  const pending = active !== undefined && settled === undefined;
  useEffect(() => {
    if (active === undefined) return;
    const controller = new AbortController();
    const settle = (result: DemoSeriesBatchReview | null) => {
      if (!controller.signal.aborted) setReceipt({ request: active, result });
    };
    void fetchDemoSeriesBatchReview(active.items, controller.signal).then(
      settle,
      () => settle(null),
    );
    return () => controller.abort();
  }, [active]);
  if (items.length === 0) return null;
  return (
    <section
      className="demo-series-batch"
      aria-label={t("demoSeriesBatchHeading")}
    >
      <h3>{t("demoSeriesBatchHeading")}</h3>
      <p>{t("demoSeriesBatchDescription", { count: items.length })}</p>
      {feedback !== undefined && <p role="status">{t(feedback)}</p>}
      <ol>
        {items.map((item, index) => {
          const row = settled?.result?.rows[index];
          const review =
            row?.state === "reviewed" ? row.preview.review : undefined;
          return (
            <li key={JSON.stringify([item.source, item.seriesId])}>
              <strong>{t("demoSeriesBatchRow", { number: index + 1 })}</strong>{" "}
              {review !== undefined ? (
                <>
                  <span>{t("demoSeriesReviewIdentity", item)}</span>
                  <p>{t(demoSeriesReviewStateMessage[review.state])}</p>
                  {review.seasons !== null && (
                    <p>
                      {t("demoEpisodeMonitoringSeasonsSelected", {
                        episodes: review.seasons
                          .map(
                            (number) => "S" + String(number).padStart(2, "0"),
                          )
                          .join(", "),
                      })}
                    </p>
                  )}
                </>
              ) : (
                row !== undefined && (
                  <span>{t("demoSeriesBatchRowHidden")}</span>
                )
              )}
              <button
                type="button"
                className="link"
                onClick={() => onRemove(index)}
              >
                {t("demoSeriesBatchRemove", { number: index + 1 })}
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        disabled={pending}
        onClick={() => setSubmitted({ items })}
      >
        {t("demoSeriesBatchSubmit")}
      </button>
      {pending ? (
        <p role="status">{t("demoSeriesBatchLoading")}</p>
      ) : (
        settled !== undefined && (
          <p role="status">
            {t(
              settled.result === null
                ? "demoSeriesBatchFailed"
                : "demoSeriesBatchComplete",
            )}
          </p>
        )
      )}
    </section>
  );
}
