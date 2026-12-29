declare module "oidc-provider" {
  type Factory =
    import("./http/local-private-oauth-runtime.js").LocalPrivateOAuthRuntimeOptions["createProvider"];
  export const Provider: new (
    ...args: Parameters<Factory>
  ) => ReturnType<Factory> & { proxy: boolean };
  type ConsentCheck = Readonly<{
    oidc: Readonly<{
      result?: { login?: unknown; consent?: { grantId?: unknown } };
    }>;
  }>;
  class Check {
    constructor(
      reason: string,
      description: string,
      check: (context: ConsentCheck) => boolean,
    );
  }
  export const interactionPolicy: {
    base: () => {
      get: (
        name: string,
      ) => { checks: { add: (check: Check) => void } } | undefined;
    };
    Check: typeof Check;
  };
  export const errors: {
    InvalidTarget: new (reason: string) => Error;
    InvalidGrant: new (reason: string) => Error;
    InvalidClientMetadata: new (reason: string) => Error;
  };
}
