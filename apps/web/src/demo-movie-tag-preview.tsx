import { useEffect, useState } from "react";
import {
  demoMovieTagsPath,
  readDemoMovieTagCatalogue,
  type DemoMovieTagChoice,
  previewDemoMovieTags,
} from "@arrpilot/core";
import type { Copy } from "./i18n";

export function DemoMovieTagPreview({
  source,
  t,
}: {
  source: string;
  t: Copy;
}) {
  const [catalogue, setCatalogue] =
    useState<ReturnType<typeof readDemoMovieTagCatalogue>>(null);
  const [loaded, setLoaded] = useState(false);
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => {
    const current = new AbortController();
    void fetch(demoMovieTagsPath + "?source=" + encodeURIComponent(source), {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal: current.signal,
    })
      .then(async (response) =>
        response.ok ? readDemoMovieTagCatalogue(await response.json()) : null,
      )
      .catch(() => null)
      .then((value) => {
        if (!current.signal.aborted) {
          setCatalogue(value?.source === source ? value : null);
          setLoaded(true);
        }
      });
    return () => current.abort();
  }, [source]);
  const choice: DemoMovieTagChoice | undefined =
    ids.length > 0 ? { source, ids } : undefined;
  const preview = previewDemoMovieTags(source, catalogue, choice);
  return (
    <fieldset>
      <legend>{t("demoFilmTagsLabel")}</legend>
      {!loaded ? (
        <p>{t("demoFilmTagsLoading")}</p>
      ) : (
        <>
          {preview.options === null ? (
            <p>{t("demoFilmTagsUnavailable")}</p>
          ) : preview.options.length === 0 ? (
            <p>{t("demoFilmTagsEmpty")}</p>
          ) : (
            preview.options.map(({ id, label }) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={ids.includes(id)}
                  onChange={({ currentTarget: { checked } }) =>
                    setIds((current) =>
                      checked
                        ? [...current, id]
                        : current.filter((value) => value !== id),
                    )
                  }
                />
                {label}
              </label>
            ))
          )}
          <p aria-live="polite">
            {preview.state === "selected"
              ? t("demoFilmTagsSelected", {
                  title: preview.selected.map(({ label }) => label).join(", "),
                })
              : t("demoFilmTagsNone")}
          </p>
        </>
      )}
    </fieldset>
  );
}
