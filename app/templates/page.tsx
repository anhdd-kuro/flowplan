import { serverT } from "@/modules/auth/i18n-server";
import { publicTemplates } from "@/modules/templates/public-templates";
import { templateCategories, templateKindLabel } from "@/modules/platform/template-categories";
import { PageIcon } from "@/modules/ui/ui/ui";
import { catalogFor } from "@/modules/templates/template-catalogs";
import { requestLocale } from "@/modules/auth/i18n-server";
export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const t = await serverT();
  return {
    title: t("Vorlagen · K-Note", "Templates · K-Note"),
    description: t(
      "Fertige Seiten und Datenbanken für K-Note: Projektplanung, Meeting-Notizen, Team-Wiki, OKRs, Kontakte und mehr – ansehen ohne Konto, mit einem Klick übernehmen.",
      "Ready-made pages and databases for K-Note: project plans, meeting notes, a team wiki, OKRs, contacts and more – view without an account, take over in one click.",
    ),
    alternates: { canonical: "/templates" },
    robots: { index: true, follow: true },
  };
}

// Public template gallery, readable without an account.
export default async function Templates({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const t = await serverT();
  const { category } = await searchParams;
  const active = category && category in templateCategories ? category : "";
  const list = await publicTemplates(active || undefined);
  // Templates that come with Flowplan, then those admins published.
  const builtIn = Object.entries(catalogFor(await requestLocale())).filter(([, t]) => !active || t.category === active);
  return (
    <main className="public-page template-gallery-page">
      <a href="/" className="public-brand flex items-center gap-fixed-8 [font-weight:700]">
        K-Note <span className="muted">/ {t("Vorlagen", "Templates")}</span>
      </a>
      <h1>{t("Vorlagengalerie", "Template gallery")}</h1>
      <p className="muted">
        {t("Fertige Seiten und Datenbanken zum Übernehmen in deinen Arbeitsbereich.", "Ready-made pages and databases to take into your workspace.")}
      </p>
      <nav className="public-views" aria-label={t("Kategorien", "Categories")}>
        <a href="/templates" aria-current={!active ? "page" : undefined}>
          {t("Alle", "All")}
        </a>
        {Object.entries(templateCategories).map(([id, label]) => (
          <a
            key={id}
            href={`/templates?category=${id}`}
            aria-current={active === id ? "page" : undefined}
          >
            {t(label)}
          </a>
        ))}
      </nav>
      <div className="template-cards [display:grid] grid-cols-[repeat(auto-fill,_minmax(theme(--spacing-fixed-200),_1fr))] gap-fixed-12 m-[theme(--spacing-fixed-16)_0]">
        {builtIn.map(([key, template]) => (
          <a key={key} className="template-card [display:grid] gap-fixed-6 p-fixed-14 [text-decoration:none]" href={`/templates/starter-${key}`}>
            <span className="template-emoji text-[length:theme(--spacing-fixed-24)] [line-height:1] mb-fixed-4" aria-hidden="true">
              {template.icon}
            </span>
            <strong>{template.name}</strong>
            <small>{template.description}</small>
            <small className="muted">
              {templateKindLabel(t, template)} · {t(templateCategories[template.category])}
            </small>
          </a>
        ))}
        {list.map((template) => (
          <a key={template.id} className="template-card [display:grid] gap-fixed-6 p-fixed-14 [text-decoration:none]" href={`/templates/${template.id}`}>
            <PageIcon
              name={template.kind === "database" ? "table" : "file"}
              size={22}
            />
            <strong>{template.name}</strong>
            <small className="muted">
              {template.kind === "database" ? t("Datenbank", "Database") : t("Dokument", "Document")}
              {template.category &&
                ` · ${t(templateCategories[template.category as keyof typeof templateCategories] || "")}`}
            </small>
          </a>
        ))}

      </div>
      <footer className="home-footnote">{t("Mit K-Note veröffentlicht", "Published with K-Note")}</footer>
    </main>
  );
}
