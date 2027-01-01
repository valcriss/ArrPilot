export type LocalAccountDirectory = Readonly<{
  page: number;
  total: number;
  items: readonly Readonly<{
    email: string;
    role: string;
    builtinRole: boolean;
    active: boolean;
    mfa: "confirmed" | "pending" | "missing";
    self: boolean;
  }>[];
}>;
