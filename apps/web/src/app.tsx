import {
  PrivateBusinessPanel,
  usePrivateBusinessContext,
} from "./private-business-context";
import { ProductionOAuthGrantsPanel } from "./production-oauth-grants-panel";
import { OwnMfaPanel, useOwnMfaView } from "./own-mfa-panel";
import { MfaPolicyPanel } from "./mfa-policy-panel";
import { CustomRoleAdminPanel } from "./custom-role-admin-panel";
import { AccountDirectoryPanel } from "./account-directory-panel";
import { WebRecoveryCodesPanel } from "./web-recovery-codes-panel";
import { WebPasskeyPanel } from "./web-passkey-panel";
import { WebPasswordChangePanel } from "./web-password-change-panel";
import { useWebSessionActivity } from "./session-activity";
import { WebSessionPanel } from "./web-session-panel";
import { AccountSecurityPanel } from "./account-security-panel";
import { DemoEpisodeBatchProvider } from "./demo-episode-batch-review";
import { DemoMonitoringSimulations } from "./demo-monitoring-simulations";
import { DemoMcpConnectionCheck } from "./demo-mcp-connection-check";
import {
  demoMixedMonitoringItemKey,
  maxDemoSeriesReviewBatch,
  type DemoMixedMonitoringBatchItem,
} from "@arrpilot/core";
import { DemoSeriesMonitoringBatch } from "./demo-series-monitoring-batch";
import { DemoObservationAgenda } from "./demo-observation-agenda";
import { DemoObservationInbox } from "./demo-observation-inbox";
import { DemoCalendarPanel } from "./demo-calendar-panel";
import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useEffect, useRef, useState } from "react";
import { instanceLabel, readDemo, type Media, type Scenario } from "./demo";

import {
  copyFor,
  readLocale,
  saveLocale,
  type Copy,
  type Message,
} from "./i18n";

import { DemoMissingMediaPanel } from "./demo-missing-films-panel";
import { DemoArrSourceDiagnosticsPanel } from "./demo-arr-source-diagnostics-panel";
import { DemoHealthPanel } from "./demo-health-panel";
import { DemoInstallationDiagnosticsPanel } from "./demo-installation-diagnostics-panel";
import { DemoMonitoringRuleReview } from "./demo-monitoring-rule-review";
import { DemoMonitoringHistoryPanel } from "./demo-monitoring-history";
import { DemoMonitoringPanel } from "./demo-monitoring-panel";
import { DemoWorksPanel } from "./demo-works-panel";
import {
  DemoCataloguePanel,
  type DemoSeriesSelection,
} from "./demo-series-panel";
import { McpSelectionPanel } from "./mcp-selection-panel";
import { DemoOAuthGrantsPanel } from "./demo-oauth-grants-panel";
import {
  DemoOAuthConsentPanel,
  readDemoOAuthConsentHandle,
} from "./demo-oauth-consent-panel";
import { DemoMovieSearchPanel } from "./demo-movie-search-panel";

const pages = {
  overview: ["overview", "overviewNote"],
  movies: ["movies", "moviesNote"],
  series: ["series", "seriesNote"],
  queue: ["queue", "queueNote"],
  calendar: ["demoCalendar", "demoCalendarIntro"],
  inbox: ["demoInboxNav", "demoInboxIntro"],
  instances: ["instances", "instancesNote"],
  mcp: ["mcp", "mcpNote"],
} as const;
type Page = keyof typeof pages;
const scenarioLabels: Record<Scenario, Message> = {
  normal: "normal",
  partial: "partial",
  empty: "empty",
};
const navIcons: Record<Page, string> = {
  overview: "M3 3h7v7H3z m11 0h7v7h-7z M3 14h7v7H3z m11 0h7v7h-7z",
  movies: "M3 5h18v14H3z M7 5v14m10-14v14M3 9h4m10 0h4M3 15h4m10 0h4",
  series: "M3 6h18v13H3z m5-4 4 4 4-4",
  calendar: "M3 5h18v16H3z M7 3v4m10-4v4M3 10h18",
  inbox: "M4 5h16v14H4z M4 13h5l2 2h2l2-2h5",
  queue: "M5 5h14M5 12h14M5 19h8m3-2 2 2 3-3",
  instances: "M4 3h16v7H4z M4 14h16v7H4z M8 6.5h.01M8 17.5h.01",
  mcp: "m9 15 6-6m-7 11 3-3m2-10 3-3m-9 12-2-2a3 3 0 0 1 0-4l4-4a3 3 0 0 1 4 0m-2 12a3 3 0 0 0 4 0l4-4a3 3 0 0 0 0-4l-2-2",
};

function Rows({ rows, empty, t }: { rows: Media[]; empty: string; t: Copy }) {
  if (rows.length === 0)
    return (
      <p className="empty" role="status">
        {empty}
      </p>
    );
  return (
    <table>
      <thead>
        <tr>
          <th scope="col"> {t("content")} </th>
          <th scope="col" className="wide">
            {" "}
            {t("instance")}{" "}
          </th>
          <th scope="col"> {t("status")} </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td>
              <strong>{row.title}</strong>
              <small>{t(row.description)}</small>
            </td>
            <td className="wide">{t(instanceLabel(row.instance))}</td>
            <td>
              <StatusBadge tone={row.tone}>{t(row.status)}</StatusBadge>
              {row.progress !== undefined && (
                <progress
                  className="progress"
                  max={100}
                  value={row.progress}
                  aria-label={t("progress", { value: row.progress })}
                />
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function McpPanel({
  t,
  oauthFixture,
  consent,
}: {
  t: Copy;
  oauthFixture: boolean;
  consent: string | null;
}) {
  return (
    <>
      <Panel title={t("mcpClients")} note={t("noConnection")}>
        {["Claude", "ChatGPT"].map((client) => (
          <div className="line" key={client}>
            <strong>{client}</strong>
            <StatusBadge>{t("notConnected")}</StatusBadge>
          </div>
        ))}
        <p className="notice"> {t("oauthNote")} </p>
      </Panel>
      {consent && (
        <DemoOAuthConsentPanel key={consent} handle={consent} t={t} />
      )}
      {oauthFixture && (
        <>
          <DemoMcpConnectionCheck t={t} />
          <DemoOAuthGrantsPanel t={t} />
        </>
      )}
      <McpSelectionPanel t={t} />
    </>
  );
}

export function App({
  sonarrFixture = false,
  radarrFixture = false,
  libraryFixture = false,
  monitoringSimulationFixture = false,
  monitoringRuleReviewFixture = false,
  healthFixture = false,
  arrSourceDiagnosticsFixture = false,
  isolatedReleaseComparisonFixture = false,
  calendarFixture = false,
  missingFilmsFixture = false,
  missingEpisodesFixture = false,
  instanceDraftFixture = false,
  oauthFixture = false,
  packagedPreview = false,
  privateWebRecoveryCodes = false,
  privateWebPasskeys = false,
  privateWebPasswordChange = false,
  privateWebSessionActivity = false,
  privateWebSessions = false,
  privateAccountSecurity = false,
  privateOwnMfa = false,
  privateAdminMfaPolicy = false,
  privateAccountDirectory = false,
  privateCustomRoles = false,
  privateSourceSetup = false,
  privateBusinessContext = false,
  privateMcpCatalogue = false,
  productionOAuthGrants = false,
}: {
  sonarrFixture?: boolean;
  radarrFixture?: boolean;
  libraryFixture?: boolean;
  monitoringSimulationFixture?: boolean;
  monitoringRuleReviewFixture?: boolean;
  healthFixture?: boolean;
  arrSourceDiagnosticsFixture?: boolean;
  isolatedReleaseComparisonFixture?: boolean;
  calendarFixture?: boolean;
  missingFilmsFixture?: boolean;
  missingEpisodesFixture?: boolean;
  instanceDraftFixture?: boolean;
  oauthFixture?: boolean;
  packagedPreview?: boolean;
  privateWebRecoveryCodes?: boolean;
  privateWebPasskeys?: boolean;
  privateWebPasswordChange?: boolean;
  privateWebSessionActivity?: boolean;
  privateWebSessions?: boolean;
  privateAccountSecurity?: boolean;
  privateOwnMfa?: boolean;
  privateAdminMfaPolicy?: boolean;
  privateAccountDirectory?: boolean;
  privateCustomRoles?: boolean;
  privateSourceSetup?: boolean;
  privateBusinessContext?: boolean;
  privateMcpCatalogue?: boolean;
  productionOAuthGrants?: boolean;
}) {
  useWebSessionActivity(privateWebSessionActivity);
  const ownMfa = useOwnMfaView(privateOwnMfa);
  const strongMfa = !privateOwnMfa || ownMfa?.assurance === "mfa";
  const [locale, setLocale] = useState(readLocale);
  const t = copyFor(locale);
  const business = usePrivateBusinessContext(privateBusinessContext);
  const businessAdmin =
    !privateBusinessContext ||
    (business.state.kind === "ready" &&
      business.state.value.capabilities.administrator);
  const businessCatalogue =
    !privateBusinessContext ||
    (business.state.kind === "ready" &&
      (business.state.value.capabilities.catalogue ||
        business.state.value.capabilities.metadataSearch));
  const businessQueue =
    !privateBusinessContext ||
    (business.state.kind === "ready" &&
      business.state.value.capabilities.queue);
  const businessCalendar =
    privateBusinessContext &&
    business.state.kind === "ready" &&
    business.state.value.capabilities.calendar;

  useEffect(() => {
    document.documentElement.lang = locale;
    saveLocale(locale);
  }, [locale]);
  const [consent] = useState(() =>
    oauthFixture || privateMcpCatalogue ? readDemoOAuthConsentHandle() : null,
  );
  const [page, setPage] = useState<Page>(
    consent ? "mcp" : sonarrFixture ? "series" : "overview",
  );
  useEffect(() => {
    if (
      privateBusinessContext &&
      ((page === "instances" && !businessAdmin) ||
        ((page === "movies" || page === "series") && !businessCatalogue) ||
        (page === "queue" && !businessQueue) ||
        (page === "calendar" && !businessCalendar))
    )
      setPage("overview");
  }, [
    privateBusinessContext,
    businessAdmin,
    businessCatalogue,
    businessQueue,
    businessCalendar,
    page,
  ]);
  const [agendaObservation, setAgendaObservation] = useState<string>();
  const [agendaSeries, setAgendaSeries] = useState<DemoSeriesSelection>();
  const [dark, setDark] = useState(false);
  const [scenario, setScenario] = useState<Scenario>("normal");
  const [instance, setInstance] = useState("all");
  const [query, setQuery] = useState("");
  const [monitoringBatch, setMonitoringBatch] = useState<
    readonly DemoMixedMonitoringBatchItem[]
  >([]);
  const [monitoringReceipt, setMonitoringReceipt] = useState<{
    ids: readonly string[];
    revision: number;
  }>();
  function addToMonitoringBatch(item: DemoMixedMonitoringBatchItem) {
    const key = demoMixedMonitoringItemKey(item);
    setMonitoringBatch((items) =>
      items.length >= maxDemoSeriesReviewBatch ||
      items.some((row) => demoMixedMonitoringItemKey(row) === key)
        ? items
        : [...items, item],
    );
  }
  const [episodeShortcut, setEpisodeShortcut] = useState<{
    selection: DemoSeriesSelection;
    revision: number;
  }>();
  const content = useRef<HTMLElement>(null);
  const fixtureSeriesPage = sonarrFixture && page === "series";
  const fixtureMoviesPage = radarrFixture && page === "movies";
  const cataloguePage = page === "movies" || page === "series";
  const view = readDemo(scenario, cataloguePage ? "all" : instance);
  const scopedInstances = view.instances.filter(
    ({ id }) => instance === "all" || instance === id,
  );
  const queueEmpty =
    scenario === "empty"
      ? t("queueNoSetup")
      : view.unavailable
        ? t("queueUnavailable")
        : t("queueEmpty");

  function go(next: Page) {
    setPage(next);
    setAgendaObservation(undefined);
    setAgendaSeries(undefined);
    setQuery("");
    if (next !== page) {
      setEpisodeShortcut(undefined);
      setMonitoringReceipt(undefined);
    }
    content.current?.focus();
  }
  function nav(caption: string, links: Page[]) {
    return (
      <nav aria-label={caption}>
        <h2>{caption}</h2>
        {links.map((key) => (
          <button
            type="button"
            className="nav"
            key={key}
            aria-current={page === key ? "page" : undefined}
            onClick={() => go(key)}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d={navIcons[key]} />
            </svg>
            {t(pages[key][0])}
          </button>
        ))}
      </nav>
    );
  }

  const instancePanel = (
    <Panel title={t("instanceHealth")} note={t("fixtureData")}>
      {scopedInstances.length ? (
        scopedInstances.map((item) => (
          <div className="line" key={item.id}>
            <p>
              <strong>{t(item.label)}</strong>
              <br />
              <small>{t(item.description)}</small>
            </p>
            <StatusBadge tone={item.tone}>{t(item.status)}</StatusBadge>
          </div>
        ))
      ) : (
        <p className="empty" role="status">
          {" "}
          {t("instanceEmpty")}{" "}
        </p>
      )}
    </Panel>
  );
  const queueRows = <Rows t={t} rows={view.queue} empty={queueEmpty} />;
  const catalogue =
    cataloguePage && !fixtureSeriesPage ? view.catalogue(page, query) : [];

  return (
    <div className="shell" data-theme={dark ? "dark" : "light"}>
      <a className="skip" href="#content">
        {" "}
        {t("skip")}{" "}
      </a>
      <aside>
        <div className="brand">
          <div className="mark" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9" />
              <path d="m15.5 8.5-2 5-5 2 2-5z" />
            </svg>
          </div>
          <div>
            <strong>ArrPilot</strong>
            <small>Sonarr · Radarr</small>
          </div>
        </div>
        {nav(t("mediaLibrary"), [
          "overview",
          ...(businessCatalogue ? (["movies", "series"] as const) : []),
          ...(calendarFixture && !privateBusinessContext
            ? (["calendar", "inbox"] as const)
            : []),
          ...(businessCalendar ? (["calendar"] as const) : []),
          ...(businessQueue ? (["queue"] as const) : []),
        ])}
        {businessAdmin
          ? nav(t("admin"), ["instances", "mcp"])
          : productionOAuthGrants
            ? nav(t("businessPersonal"), ["mcp"])
            : null}
        <div className="aside-foot">
          {" "}
          {t(privateBusinessContext ? "businessFooter" : "footer")}{" "}
        </div>
      </aside>
      <div className="wrap">
        <header className="top">
          <div className="crumb">
            ArrPilot / <strong>{t(pages[page][0])}</strong>
          </div>
          <div className="controls">
            <select
              aria-label={t("language")}
              value={locale}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "fr" || value === "en") setLocale(value);
              }}
            >
              <option value="fr">FR</option>
              <option value="en">EN</option>
            </select>
            <Button aria-pressed={dark} onClick={() => setDark(!dark)}>
              {dark ? t("light") : t("dark")}
            </Button>
          </div>
        </header>
        <main id="content" ref={content} tabIndex={-1}>
          {packagedPreview && !privateBusinessContext && (
            <p className="notice" role="status">
              {t(
                privateSourceSetup
                  ? "privateSourceSetupNotice"
                  : "packagedPreviewNotice",
              )}
            </p>
          )}

          <div className="intro">
            <div>
              <p className="eyebrow"> {t("mediaConsole")} </p>
              <h1>{t(pages[page][0])}</h1>
              <p className="sub">
                {t(
                  privateBusinessContext
                    ? page === "instances"
                      ? "businessAdminNote"
                      : page === "mcp"
                        ? "businessMcpNote"
                        : "businessSourcesNote"
                    : fixtureSeriesPage
                      ? "sonarrFixtureIntro"
                      : fixtureMoviesPage
                        ? "radarrFixtureIntro"
                        : pages[page][1],
                )}
              </p>
            </div>
            {!privateBusinessContext &&
              scenario !== "empty" &&
              !cataloguePage &&
              page !== "mcp" &&
              page !== "calendar" &&
              page !== "inbox" && (
                <label htmlFor="instance">
                  {" "}
                  {t("instance")}{" "}
                  <select
                    id="instance"
                    value={instance}
                    onChange={(event) => setInstance(event.target.value)}
                  >
                    <option value="all"> {t("all")} </option>
                    {view.instances.map((item) => (
                      <option value={item.id} key={item.id}>
                        {t(item.label)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
          </div>
          {!privateBusinessContext && (
            <p className="demo">
              <strong> {t("demoTitle")} </strong> {t("demoNote")}{" "}
              {(instanceDraftFixture || privateSourceSetup) && (
                <a href="/configuration/instances">{t("arrDraftSettings")}</a>
              )}
            </p>
          )}
          {privateBusinessContext && businessAdmin && page === "instances" && (
            <p>
              <a href="/configuration/instances">{t("arrDraftSettings")}</a>
            </p>
          )}
          {privateBusinessContext &&
            (page === "overview" ||
              page === "movies" ||
              page === "series" ||
              page === "queue" ||
              page === "calendar" ||
              page === "inbox") && (
              <PrivateBusinessPanel
                page={page}
                state={business.state}
                refresh={business.refresh}
                beginRead={business.beginRead}
                t={t}
                locale={locale}
              />
            )}
          {!privateBusinessContext &&
            !fixtureSeriesPage &&
            page !== "calendar" &&
            page !== "inbox" && (
              <div className="scenarios">
                <label htmlFor="scenario"> {t("scenario")} </label>
                <select
                  id="scenario"
                  value={scenario}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (
                      value === "normal" ||
                      value === "partial" ||
                      value === "empty"
                    ) {
                      setScenario(value);
                      setInstance("all");
                    }
                  }}
                >
                  {Object.entries(scenarioLabels).map(([id, label]) => (
                    <option value={id} key={id}>
                      {t(label)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          {!privateBusinessContext &&
            !fixtureSeriesPage &&
            view.partial &&
            page !== "mcp" &&
            page !== "calendar" &&
            page !== "inbox" && (
              <p className="notice" role="status">
                <strong> {t("partialTitle")} </strong> {t("partialNote")}{" "}
              </p>
            )}
          {!privateBusinessContext && page === "overview" && (
            <>
              {scenario === "normal" && instance === "all" && (
                <div className="metrics" aria-label={t("metrics")}>
                  {[
                    [t("trackedMovies"), 248],
                    [t("trackedSeries"), 62],
                    [t("transferring"), 1],
                    [t("attention"), 1],
                  ].map(([label, count]) => (
                    <div className="metric" key={label}>
                      <small>{label}</small>
                      <b>{count}</b>
                    </div>
                  ))}
                </div>
              )}
              <div className="columns">
                <div>
                  <Panel
                    title={t("recent")}
                    note={t("recentNote")}
                    action={
                      <button
                        type="button"
                        className="link"
                        onClick={() => go("queue")}
                      >
                        {" "}
                        {t("viewQueue")}{" "}
                      </button>
                    }
                  >
                    {queueRows}
                  </Panel>
                </div>
                <div>
                  {instancePanel}
                  {scenario === "normal" &&
                    scopedInstances.some(({ tone }) => tone === "warn") && (
                      <Panel title={t("attention")} note={t("oneAlert")}>
                        <div className="notice">
                          <strong> {t("storageTitle")} </strong>
                          <p> {t("storageNote")} </p>
                        </div>
                      </Panel>
                    )}
                </div>
              </div>
            </>
          )}
          {page === "overview" && privateOwnMfa && ownMfa && (
            <OwnMfaPanel locale={locale} view={ownMfa} />
          )}
          {page === "overview" && privateWebRecoveryCodes && strongMfa && (
            <WebRecoveryCodesPanel locale={locale} />
          )}
          {page === "overview" && privateWebPasskeys && strongMfa && (
            <WebPasskeyPanel locale={locale} />
          )}
          {page === "overview" &&
            privateWebPasswordChange &&
            (!privateOwnMfa || ownMfa) && (
              <WebPasswordChangePanel
                locale={locale}
                passwordOnly={ownMfa?.assurance === "password-only"}
              />
            )}
          {page === "overview" && privateWebSessions && (
            <WebSessionPanel locale={locale} />
          )}
          {page === "overview" && privateAccountSecurity && (
            <AccountSecurityPanel locale={locale} />
          )}
          {page === "mcp" && productionOAuthGrants && (
            <ProductionOAuthGrantsPanel locale={locale} />
          )}
          {!privateBusinessContext &&
            page === "overview" &&
            monitoringRuleReviewFixture && (
              <DemoMonitoringRuleReview french={locale === "fr"} />
            )}
          {!privateBusinessContext && page === "queue" && (
            <Panel title={t("imports")} note={t("noDownloads")}>
              {queueRows}
            </Panel>
          )}
          {businessAdmin && page === "instances" && privateAdminMfaPolicy && (
            <MfaPolicyPanel locale={locale} />
          )}
          {businessAdmin && page === "instances" && privateAccountDirectory && (
            <AccountDirectoryPanel locale={locale} />
          )}
          {businessAdmin && page === "instances" && privateCustomRoles && (
            <CustomRoleAdminPanel locale={locale} />
          )}
          {!privateBusinessContext &&
            page === "instances" &&
            instanceDraftFixture && <DemoInstallationDiagnosticsPanel t={t} />}
          {!privateBusinessContext &&
            page === "instances" &&
            arrSourceDiagnosticsFixture && (
              <DemoArrSourceDiagnosticsPanel t={t} locale={locale} />
            )}
          {!privateBusinessContext &&
            page === "instances" &&
            (healthFixture ? (
              <DemoHealthPanel
                t={t}
                locale={locale}
                calendarFixture={calendarFixture}
              />
            ) : (
              instancePanel
            ))}
          {page === "mcp" &&
            (privateMcpCatalogue && consent ? (
              <DemoOAuthConsentPanel
                key={consent}
                handle={consent}
                t={t}
                privateCatalogue
              />
            ) : !privateBusinessContext ? (
              <McpPanel t={t} oauthFixture={oauthFixture} consent={consent} />
            ) : null)}
          {!privateBusinessContext &&
            calendarFixture &&
            page === "calendar" &&
            (agendaObservation === undefined ? (
              <DemoCalendarPanel
                key={
                  agendaSeries === undefined
                    ? "agenda"
                    : "agenda:" +
                      agendaSeries.source +
                      ":" +
                      agendaSeries.seriesId
                }
                t={t}
                locale={locale}
                initialSeries={agendaSeries}
              />
            ) : (
              <DemoObservationAgenda
                key={agendaObservation}
                id={agendaObservation}
                t={t}
                locale={locale}
                reset={() => go("calendar")}
              />
            ))}
          {!privateBusinessContext && calendarFixture && page === "inbox" && (
            <DemoObservationInbox
              t={t}
              locale={locale}
              openAgenda={(id) => {
                go("calendar");
                setAgendaObservation(id);
              }}
            />
          )}
          {!privateBusinessContext && cataloguePage && (
            <DemoEpisodeBatchProvider key={page} t={t}>
              <div className="search">
                <label>
                  {" "}
                  {t("filter")}{" "}
                  <input
                    type="search"
                    autoComplete="off"
                    maxLength={160}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
              </div>
              {fixtureMoviesPage && healthFixture && (
                <DemoMovieSearchPanel t={t} />
              )}
              {missingFilmsFixture && fixtureMoviesPage && (
                <DemoMissingMediaPanel
                  key="missing-films"
                  view="films"
                  t={t}
                  compareReleases={isolatedReleaseComparisonFixture}
                />
              )}
              {missingEpisodesFixture && fixtureSeriesPage && (
                <DemoMissingMediaPanel
                  key={episodeShortcut?.revision ?? "missing-episodes"}
                  initialSeries={episodeShortcut?.selection}
                  compareReleases={isolatedReleaseComparisonFixture}
                  view="episodes"
                  t={t}
                />
              )}
              {libraryFixture && (fixtureSeriesPage || fixtureMoviesPage) && (
                <DemoMonitoringPanel key={"monitoring:" + page} t={t} />
              )}
              {libraryFixture && (fixtureSeriesPage || fixtureMoviesPage) && (
                <DemoMonitoringHistoryPanel
                  key={"monitoring-history:" + page}
                  t={t}
                />
              )}
              {monitoringSimulationFixture &&
                (fixtureSeriesPage || fixtureMoviesPage) && (
                  <DemoMonitoringSimulations
                    key={`simulation-history:${page}:${monitoringReceipt?.revision ?? 0}`}
                    t={t}
                    receiptIds={monitoringReceipt?.ids}
                  />
                )}
              {libraryFixture && (fixtureSeriesPage || fixtureMoviesPage) && (
                <DemoWorksPanel
                  key={"works:" + page}
                  kind={fixtureMoviesPage ? "radarr" : "sonarr"}
                  t={t}
                />
              )}
              {libraryFixture &&
                (fixtureSeriesPage || fixtureMoviesPage) &&
                monitoringBatch.length > 0 && (
                  <DemoSeriesMonitoringBatch
                    key={JSON.stringify([page, monitoringBatch])}
                    t={t}
                    items={monitoringBatch}
                    recordSimulation={monitoringSimulationFixture}
                    onReviewSimulation={(ids) =>
                      setMonitoringReceipt((previous) => ({
                        ids,
                        revision: (previous?.revision ?? 0) + 1,
                      }))
                    }
                    onRemove={(index) =>
                      setMonitoringBatch((items) =>
                        items.filter((_, n) => n !== index),
                      )
                    }
                    onRemoveSource={(source) =>
                      setMonitoringBatch((items) =>
                        items.filter((item) => item.source !== source),
                      )
                    }
                  />
                )}
              {fixtureSeriesPage || fixtureMoviesPage ? (
                <DemoCataloguePanel
                  key={page}
                  multisource={libraryFixture}
                  monitoringSelection={
                    libraryFixture
                      ? { items: monitoringBatch, add: addToMonitoringBatch }
                      : undefined
                  }
                  kind={fixtureMoviesPage ? "movies" : "series"}
                  t={t}
                  query={query}
                  onOpenAgenda={
                    calendarFixture && fixtureSeriesPage && libraryFixture
                      ? ({ source, seriesId }) => {
                          go("calendar");
                          setAgendaSeries({ source, seriesId });
                        }
                      : undefined
                  }
                  onMissingEpisodes={
                    missingEpisodesFixture &&
                    fixtureSeriesPage &&
                    libraryFixture
                      ? (selection) =>
                          setEpisodeShortcut((previous) => ({
                            selection,
                            revision: (previous?.revision ?? 0) + 1,
                          }))
                      : undefined
                  }
                />
              ) : (
                <Panel
                  title={t("demoCatalogue")}
                  note={t("result", { count: catalogue.length })}
                >
                  <Rows
                    t={t}
                    rows={catalogue}
                    empty={
                      scenario === "empty" ? t("instanceEmpty") : t("noMatch")
                    }
                  />
                </Panel>
              )}
            </DemoEpisodeBatchProvider>
          )}
        </main>
      </div>
    </div>
  );
}
