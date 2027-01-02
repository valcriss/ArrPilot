import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ProxyLibraryPreview } from "./proxy-library-preview";
import { App } from "./app";
import "./styles.css";

const root = document.querySelector("#root");
if (!root) throw new Error("ArrPilot root missing");
createRoot(root).render(
  <StrictMode>
    {root.hasAttribute("data-proxy-library-preview") ? (
      <ProxyLibraryPreview />
    ) : (
      <App
        sonarrFixture={root.hasAttribute("data-sonarr-fixture")}
        missingEpisodesFixture={root.hasAttribute(
          "data-missing-episodes-fixture",
        )}
        missingFilmsFixture={root.hasAttribute("data-missing-films-fixture")}
        calendarFixture={root.hasAttribute("data-calendar-fixture")}
        healthFixture={root.hasAttribute("data-health-fixture")}
        isolatedReleaseComparisonFixture={root.hasAttribute(
          "data-isolated-release-comparison-fixture",
        )}
        arrSourceDiagnosticsFixture={root.hasAttribute(
          "data-arr-source-diagnostics-fixture",
        )}
        monitoringSimulationFixture={root.hasAttribute(
          "data-monitoring-simulation-fixture",
        )}
        monitoringRuleReviewFixture={root.hasAttribute(
          "data-monitoring-rule-review-fixture",
        )}
        libraryFixture={root.hasAttribute("data-library-fixture")}
        radarrFixture={root.hasAttribute("data-radarr-fixture")}
        oauthFixture={root.hasAttribute("data-oauth-grants-fixture")}
        packagedPreview={root.hasAttribute("data-packaged-preview")}
        privateWebRecoveryCodes={root.hasAttribute(
          "data-private-web-recovery-codes",
        )}
        privateWebPasskeys={root.hasAttribute("data-private-web-passkeys")}
        privateWebPasswordChange={root.hasAttribute(
          "data-private-web-password-change",
        )}
        privateWebSessionActivity={root.hasAttribute(
          "data-private-web-session-activity",
        )}
        privateWebSessions={root.hasAttribute("data-private-web-sessions")}
        privateAccountSecurity={root.hasAttribute(
          "data-private-account-security",
        )}
        privateOwnMfa={root.hasAttribute("data-private-own-mfa")}
        privateAdminMfaPolicy={root.hasAttribute(
          "data-private-admin-mfa-policy",
        )}
        privateAccountDirectory={root.hasAttribute(
          "data-private-account-directory",
        )}
        privateSystemHealth={root.hasAttribute("data-private-system-health")}
        privateCustomRoles={root.hasAttribute("data-private-custom-role-admin")}
        privateMcpCatalogue={root.hasAttribute("data-private-mcp-catalogue")}
        productionOAuthGrants={root.hasAttribute(
          "data-production-oauth-grants",
        )}
        privateSourceSetup={root.hasAttribute("data-private-source-setup")}
        privateBusinessContext={root.hasAttribute(
          "data-private-business-context",
        )}
        instanceDraftFixture={root.hasAttribute("data-instance-draft-fixture")}
      />
    )}
  </StrictMode>,
);
