import { requestLocale } from "@/modules/auth/i18n-server";
import { translatorFor } from "@/modules/i18n/i18n-labels";
import { localizedMessage } from "@/modules/i18n/i18n-errors";
import { moduleOff } from "@/modules/feature-modules/instance-modules";
import { PublicLegalFooter } from "@/modules/publishing/ui/legal-footer-server";
import { ExternalLinkGuard } from "@/modules/publishing/ui/external-link-guard";
import { activeUser } from "@/modules/auth/auth";
import { HttpError } from "@/modules/platform/http-error";
import { getForm } from "@/modules/forms/forms";
import { formPrefill } from "@/modules/app-shell/feedback";
import FormClient from "@/modules/forms/ui/form-client";
import { surveyClosed } from "@/modules/database-model/survey";
import { one } from "@/modules/platform/db";
import { workspaceLook } from "@/modules/appearance/workspace-fonts";
import { WorkspaceThemeStyle } from "@/modules/appearance/ui/workspace-theme-style";
import { redirect } from "next/navigation";
import { appOrigin, publicPagesOrigin } from "@/modules/publishing/public-pages";
import { servedOnPublicHost } from "@/modules/publishing/public-pages-server";
export const dynamic = "force-dynamic";
export default async function FormPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await requestLocale();
  const t = translatorFor(locale);
  const { token } = await params;
  const query = await searchParams;
  // With an address for public pages (PUBLIC_PAGES_URL, #819): public forms
  // there, members-only forms on the app's address, which has the session.
  // Temporary redirects: a form can switch between the two.
  const publicPages = publicPagesOrigin();
  if (publicPages) {
    const stored = await one<{ internal: number }>("SELECT internal FROM forms WHERE token=?", token);
    const onPublic = await servedOnPublicHost();
    if (stored && stored.internal && onPublic) redirect(`${appOrigin()}/forms/${encodeURIComponent(token)}`);
    if (stored && !stored.internal && !onPublic) redirect(`${publicPages}/forms/${encodeURIComponent(token)}`);
  }
  // Forms switched off for the instance (#386): closed, with a message.
  if (await moduleOff("forms"))
    return (
      <main className="public-page">
        <a className="public-brand flex items-center gap-fixed-8 [font-weight:700]" href="/">
          K-Note
        </a>
        <h1>{t("Formular", "Form")}</h1>
        <p>{t("Dieses Formular ist nicht verfügbar: Formulare sind auf dieser Instanz ausgeschaltet.", "This form is not available: forms are switched off on this instance.")}</p>
      </main>
    );
  try {
    const form = await getForm(token, await activeUser());
    const survey = form.config.survey?.enabled ? form.config.survey : null;
    const state = survey ? surveyClosed(survey, (await one<{ n: number }>("SELECT count(*) n FROM form_submissions WHERE form_token=?", token))?.n || 0) : null;
    return (
      <>
      {/* The look of the form's workspace (#196). */}
      <WorkspaceThemeStyle look={await workspaceLook(form.workspace_id)} fontUrl={(id) => `/api/forms/${token}/fonts/${id}`} />
      <FormClient
        closed={state === "full" ? t("Diese Umfrage hat genug Antworten – danke für dein Interesse.", "This survey has enough answers – thank you for your interest.") : state ? t("Diese Umfrage ist geschlossen.", "This survey is closed.") : ""}
        token={token}
        config={form.config}
        title={form.title}
        fields={form.fields}
        anonymous={!!form.anonymous}
        internal={!!form.internal}
        members={form.members}
        related={form.related}
        // Opened from "Feedback" (#846, modules/app-shell/feedback.ts): the diagnostic
        // fields where the form has matching text or select properties.
        prefill={formPrefill(form.fields, query, { bug: t("Fehler", "Bug"), idea: t("Idee", "Idea") })}
      />
      {/* Links to other sites ask first on public forms (#819). */}
      {!form.internal && <ExternalLinkGuard />}
      {/* "Inhalt melden" (modules/publishing/content-reports.ts): public forms only. */}
      <PublicLegalFooter report={form.internal ? undefined : { form: token }} userContent={!form.internal} />
      </>
    );
  } catch (e) {
    return (
      <main className="public-page">
        <a className="public-brand flex items-center gap-fixed-8 [font-weight:700]" href="/">
          K-Note
        </a>
        <h1>{t("Formular", "Form")}</h1>
        <p>
          {e instanceof HttpError
            ? localizedMessage(e.message, locale)
            : t("Formular konnte nicht geladen werden.", "The form could not be loaded.")}
        </p>
        {e instanceof HttpError && e.status === 401 && (
          // The sign-in page with every way this instance offers (password,
          // passkey, SSO, LDAP); afterwards back to this form (#416).
          <a className="button primary" href={`/login?form=${encodeURIComponent(token)}`}>
            {t("Anmelden", "Sign in")}
          </a>
        )}
      </main>
    );
  }
}
