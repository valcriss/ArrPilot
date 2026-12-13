import type { ReadStream } from "node:tty";

export type PrivatePrompt = (
  label: string,
  signal: AbortSignal,
) => Promise<string | null>;

const maximumLength = 1024;

/** Disable echo for the whole ceremony, including between prompts. */
export function openPrivateTerminal(
  input: ReadStream,
  display: (value: string) => void,
  cancel: () => void,
): { prompt: PrivatePrompt; close: () => void } {
  const previousRaw = input.isRaw;
  let active: { line: string[]; finish: (accept: boolean) => void } | undefined;
  let closed = false;

  const receive = (chunk: string) => {
    if (["\x03", "\x04", "\x1b"].some((key) => chunk.includes(key))) {
      cancel();
      return;
    }
    const current = active;
    if (!current) return;
    for (const char of chunk) {
      if (char === "\r" || char === "\n") {
        current.finish(true);
        return; // Discard any pasted lines after the current answer.
      }
      if (char === "\b" || char === "\x7f") {
        current.line.pop();
      } else if (
        /\p{C}|\uFFFD/u.test(char) ||
        current.line.length >= maximumLength
      ) {
        cancel();
        return;
      } else {
        current.line.push(char);
      }
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    active?.finish(false);
    input.off("data", receive).off("end", cancel).off("error", cancel);
    input.pause();
    input.setRawMode(previousRaw);
  };

  try {
    input.setRawMode(true);
    input.setEncoding("utf8");
    input.on("data", receive).once("end", cancel).once("error", cancel);
    input.resume();
  } catch (error) {
    close();
    throw error;
  }

  return {
    close,
    prompt: (label, signal) =>
      new Promise((resolve, reject) => {
        if (closed || active || signal.aborted) {
          resolve(null);
          return;
        }
        const line: string[] = [];
        const finish = (accept: boolean) => {
          active = undefined;
          signal.removeEventListener("abort", stop);
          const value = accept ? line.join("") : null;
          line.length = 0;
          try {
            display("\n");
            resolve(value);
          } catch (error) {
            reject(error);
          }
        };
        const stop = () => finish(false);
        active = { line, finish };
        signal.addEventListener("abort", stop, { once: true });
        try {
          display(label);
        } catch {
          finish(false);
        }
      }),
  };
}
