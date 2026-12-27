import { useEffect, useState } from "react";
import { resources, type Row } from "../data/resources";
import { canReadResource } from "../lib/access";
import { companyPermissionRows, membershipCompanyId } from "../lib/company-access";
import { loadResource } from "../lib/data-api";
import { Empty, Icon } from "./ui";

type Props = {
  membership: Row;
  demo: boolean;
  roles: string[];
  grants: string[];
  catalog: Row[];
  clientId: string;
};

export default function MembershipPermissions({ membership, demo, roles, grants, catalog, clientId }: Props) {
  const companyId = membershipCompanyId(membership) || clientId;
  const canRead = canReadResource("company-roles", roles, grants);
  const [roleCatalog, setRoleCatalog] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setRoleCatalog([]);
    setError("");
    setLoading(false);
    if (demo || !canRead || !companyId) return () => { active = false; };
    setLoading(true);
    async function load() {
      const rows: Row[] = [];
      const seen = new Set<string>();
      let token = "";
      try {
        const resource = resources.find((item) => item.id === "company-roles");
        if (!resource) throw new Error("Каталог корпоративних ролей не налаштовано.");
        do {
          if (!active) return;
          if (seen.has(token)) throw new Error("API повторив сторінку ролей. Оновіть деталі членства.");
          seen.add(token);
          const page = await loadResource(resource, companyId, token);
          if (!active) return;
          rows.push(...page.rows);
          if (!page.hasNext) break;
          if (!page.nextPageToken) throw new Error("API не надав курсор наступної сторінки ролей.");
          token = page.nextPageToken;
        } while (active);
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : "Не вдалося завантажити корпоративні ролі.");
      } finally {
        if (active) { setRoleCatalog(rows); setLoading(false); }
      }
    }
    void load();
    return () => { active = false; };
  }, [companyId, demo, canRead]);

  const permissionRows = companyPermissionRows({ ...membership, clientId: companyId }, demo ? catalog : canRead ? roleCatalog : []);
  const partial = !demo && (!canRead || !companyId || Boolean(error));

  return (
    <section className="detail-section" aria-label="Налаштовані дозволи членства">
      <h3>Дозволи в компанії</h3>
      <p>Правила корпоративних ролей та особисті ALLOW/DENY overrides. Остаточне рішення для операції також залежить від актуальних станів identity, компанії, членства та політики ресурсу.</p>
      {loading && <p className="inline-note" role="status"><Icon name="LoaderCircle" className="spin" size={16} /> Завантажуємо дозволи ролей…</p>}
      {partial && <div className="error-message" role="status"><Icon name="AlertCircle" /><span>{error || (!companyId ? "Компанію членства не визначено." : "Немає права перегляду каталогу корпоративних ролей.")} Таблиця неповна; доступні особисті правила показано нижче.</span></div>}
      {permissionRows.length ? (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Функція</th><th>Дія</th><th>Ефект правила</th><th>Джерело</th><th>Тип ресурсу</th><th>ID ресурсу</th></tr></thead>
            <tbody>{permissionRows.map((permission, index) => (
              <tr key={`${permission.source}-${permission.featureCode}-${permission.action}-${index}`}>
                <td>{permission.featureCode}</td><td>{permission.action}</td><td>{permission.effect || "—"}</td>
                <td>{permission.source}</td><td>{permission.resourceType || "Усі ресурси функції"}</td><td>{permission.resourceId || "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : !loading && <Empty icon="KeyRound" title={partial ? "Немає видимих особистих правил" : "Налаштованих правил не знайдено"} text={partial ? "Дозволи корпоративних ролей недоступні для перевірки." : "Перевірте призначені ролі та політику членства цієї компанії."} />}
    </section>
  );
}
