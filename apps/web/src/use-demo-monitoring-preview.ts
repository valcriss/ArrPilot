import { useEffect, useState } from "react";

export function useDemoMonitoringPreview<Request, Result>(
  path: string,
  read: (input: unknown, request: Request) => Result | null,
  onSettled?: (request: Request, result: Result | null) => void,
) {
  const [request, setRequest] = useState<Request>();
  const [receipt, setReceipt] = useState<{
    request: Request;
    result: Result | null;
  }>();
  const current =
    request !== undefined && receipt?.request === request ? receipt : undefined;
  useEffect(() => {
    if (request === undefined) return;
    const controller = new AbortController();
    const settle = (result: Result | null) => {
      if (!controller.signal.aborted) {
        setReceipt({ request, result });
        onSettled?.(request, result);
      }
    };
    void (async () => {
      const response = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      return response.ok ? read(await response.json(), request) : null;
    })().then(settle, () => settle(null));
    return () => controller.abort();
  }, [path, read, request, onSettled]);
  return { request, setRequest, current };
}
