import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import { createProductionPrivateHttpArrReadChannel } from "../network/production-private-http-arr-read-channel.js";
import type { VerifiedArrConnect } from "./verified-arr-status.js";

/** Only an explicit production collector and a pinned HTTP approval can
 * select the restricted private GET channel. HTTPS remains the default. */
export function productionObservationTransport(
  pin: Readonly<{ allowPlainHttp?: true | undefined }>,
  productionPlainHttpRead?: true,
  connect?: VerifiedArrConnect,
) {
  return productionPlainHttpRead === true && pin.allowPlainHttp === true
    ? {
        connect: createProductionPrivateHttpArrReadChannel(),
        productionPlainHttpRead: true as const,
      }
    : { connect: connect ?? createLocalVerifiedArrChannel() };
}
