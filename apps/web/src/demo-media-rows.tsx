import { StatusBadge } from "@arrpilot/ui";
import { instanceLabel, type Media } from "./demo";
import type { Copy } from "./i18n";

export function DemoMediaRows({
  rows,
  empty,
  t,
}: {
  rows: Media[];
  empty: string;
  t: Copy;
}) {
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
