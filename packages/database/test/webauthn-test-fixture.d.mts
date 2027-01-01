import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
} from "@simplewebauthn/server";
type ClientOverrides = {
  type?: string;
  challenge?: string;
  origin?: string;
  crossOrigin?: boolean;
  topOrigin?: string;
};
export function fixtureAuthenticator(
  origin: string,
  rpID: string,
): Readonly<{
  id: string;
  registration(
    challenge: string,
    config?: {
      client?: ClientOverrides;
      flags?: number;
      counter?: number;
      fmt?: string;
    },
  ): RegistrationResponseJSON;
  assertion(
    challenge: string,
    counter: number,
    config?: { client?: ClientOverrides; flags?: number; handle?: string },
  ): AuthenticationResponseJSON;
}>;
