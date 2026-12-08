import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck } from 'lucide-react';

export const WebsitePoliciesPage: React.FC = () => {
  useEffect(() => {
    const previousTitle = document.title;
    const description =
      'Learn how Semix Labs uses Google Analytics, what website usage data may be collected, and how to manage analytics preferences.';
    document.title = 'Website Policies | Semix Labs';

    let meta = document.querySelector('meta[name="description"]');
    const createdMeta = !meta;
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'description');
      document.head.appendChild(meta);
    }
    const previousDescription = meta.getAttribute('content');
    meta.setAttribute('content', description);

    return () => {
      document.title = previousTitle;
      if (createdMeta) {
        meta?.remove();
      } else if (previousDescription !== null) {
        meta?.setAttribute('content', previousDescription);
      }
    };
  }, []);

  return (
    <div className="bg-slate-50/70">
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <div className="max-w-3xl">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#561269]/15 bg-[#561269]/5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#561269]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Website Information
            </div>
            <h1 className="text-3xl font-black tracking-tight text-slate-950 sm:text-5xl">
              Website Policies
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-8 text-slate-600 sm:text-lg">
              This page explains how Semix Labs uses website analytics and how visitors can manage
              analytics preferences.
            </p>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <article className="max-w-3xl space-y-8">
          <section className="border-b border-slate-200 pb-8">
            <h2 className="text-xl font-bold text-slate-950 sm:text-2xl">
              Website Analytics and Usage Data
            </h2>
            <div className="mt-4 space-y-4 text-sm leading-7 text-slate-600 sm:text-base">
              <p>
                Semix Labs uses Google Analytics 4 (GA4) to understand how visitors use the website
                and to improve the browsing and shopping experience. Analytics may record activity
                such as:
              </p>
              <ul className="list-disc space-y-2 pl-5 marker:text-[#561269]">
                <li>Pages visited and navigation activity.</li>
                <li>Products viewed and product-list interactions.</li>
                <li>Buttons and links clicked, and general website interactions.</li>
                <li>Engagement information, such as time spent and activity on the website.</li>
                <li>General traffic sources, such as referring websites.</li>
                <li>Shopping and conversion activity, including cart, checkout, and completed orders.</li>
              </ul>
              <p>
                Shopping events may include product details, quantities, prices, currency, transaction
                identifiers, and applicable shipping, tax, or discount amounts so that aggregate
                shopping and revenue reports can be prepared.
              </p>
              <p>
                We do not intentionally send customer names, phone numbers, email addresses, shipping
                addresses, passwords, or payment credentials to Google Analytics. Raw search queries
                are not sent as analytics search terms.
              </p>
            </div>
          </section>

          <section className="border-b border-slate-200 pb-8">
            <h2 className="text-xl font-bold text-slate-950 sm:text-2xl">
              Analytics Preferences and Privacy Controls
            </h2>
            <div className="mt-4 space-y-4 text-sm leading-7 text-slate-600 sm:text-base">
              <p>
                Semix Labs uses Google Consent Mode. Analytics storage is denied by default. While
                storage is denied, GA4 may receive cookieless measurement events where permitted by
                applicable requirements. Allowing analytics cookies enables analytics storage for
                richer reporting.
              </p>
              <p>
                Visitors can review or change the analytics storage preference at any time using
                <strong> Cookie Settings</strong> in the website footer. Browser privacy settings or
                extensions can also be used to restrict analytics requests.
              </p>
            </div>
          </section>

          <section className="border-b border-slate-200 pb-8">
            <h2 className="text-xl font-bold text-slate-950 sm:text-2xl">
              Analytics Data Handling
            </h2>
            <div className="mt-4 space-y-4 text-sm leading-7 text-slate-600 sm:text-base">
              <p>
                Analytics information is used to understand general website and shopping activity,
                improve site content and navigation, and measure product and order performance. We
                configure analytics to avoid advertising personalization and limit event data to
                information needed for these reports.
              </p>
              <p>
                Google processes analytics information under its applicable service terms and privacy
                practices. Data handling and retention are also affected by the GA4 property
                configuration.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-bold text-slate-950 sm:text-2xl">
              Other Website Policies
            </h2>
            <p className="mt-4 text-sm leading-7 text-slate-600 sm:text-base">
              For information about product returns, replacements, warranties, shipping damage, and
              refunds, please review our Return &amp; Refund Policy.
            </p>
            <Link
              to="/return-policy"
              className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-[#561269] hover:text-[#3f0d4d]"
            >
              Return &amp; Refund Policy <ArrowRight className="h-4 w-4" />
            </Link>
          </section>
        </article>
      </main>
    </div>
  );
};
