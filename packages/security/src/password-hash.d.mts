export function isSupportedPassword(password: unknown): password is string;

export function hashPassword(password: string): Promise<string>;

export function verifyPassword(
  password: string,
  encoded: unknown,
): Promise<boolean>;

export function verifyWebLoginPassword(
  password: unknown,
  encoded: unknown,
): Promise<boolean>;
