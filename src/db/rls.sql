-- Hira PostgreSQL Row-Level Security (RLS) Policy Migration
-- Idempotent: safe to re-run on any Neon branch / environment.
--
-- Architecture:
--   1. Creates a restricted NOLOGIN NOBYPASSRLS role (`hira_app`) and grants it
--      membership to CURRENT_USER (e.g. `neondb_owner`) so application transactions
--      can drop privileges via `SET LOCAL ROLE hira_app`.
--   2. Revokes default table access from PUBLIC so unprivileged roles cannot read
--      or mutate tables directly.
--   3. Enables AND forces RLS across all 8 public tables.
--   4. Scopes every policy to `hira_app` using transaction-local session variables:
--        - `app.current_user_id`  (authenticated Hira user.id)
--        - `app.current_wallet`   (lowercase EVM wallet address)
--        - `app.invoice_slug`     (checkout slug for unauthenticated `/pay/[slug]`)
--      `neondb_owner` retains BYPASSRLS for migrations, Privy auth bootstrap,
--      Telegram webhooks, and background scrapers.

-- 1. Restricted application role (NOLOGIN, NOBYPASSRLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hira_app') THEN
    CREATE ROLE hira_app NOLOGIN NOBYPASSRLS;
  ELSE
    ALTER ROLE hira_app NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;

DO $$
BEGIN
  EXECUTE format('GRANT hira_app TO %I', current_user);
END
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO hira_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO hira_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hira_app;

-- 2. Transaction-local RLS context helper functions
CREATE OR REPLACE FUNCTION public.hira_current_user_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '');
$$;

CREATE OR REPLACE FUNCTION public.hira_current_wallet()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT NULLIF(lower(current_setting('app.current_wallet', true)), '');
$$;

CREATE OR REPLACE FUNCTION public.hira_current_invoice_slug()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT NULLIF(current_setting('app.invoice_slug', true), '');
$$;

GRANT EXECUTE ON FUNCTION public.hira_current_user_id() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_current_wallet() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_current_invoice_slug() TO hira_app;

-- 3. Enable & Force RLS on all 8 tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;

ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunities FORCE ROW LEVEL SECURITY;

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.milestones FORCE ROW LEVEL SECURITY;

ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_attempts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposals FORCE ROW LEVEL SECURITY;

ALTER TABLE public.agent_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_api_keys FORCE ROW LEVEL SECURITY;

-- 4. Table Policies (`TO hira_app`)

-- 4.1 users: strictly self-read & self-update (protects email, telegram_link_token, privy_user_id)
DROP POLICY IF EXISTS users_self_select ON public.users;
CREATE POLICY users_self_select ON public.users
  FOR SELECT TO hira_app
  USING (id = public.hira_current_user_id());

DROP POLICY IF EXISTS users_self_update ON public.users;
CREATE POLICY users_self_update ON public.users
  FOR UPDATE TO hira_app
  USING (id = public.hira_current_user_id())
  WITH CHECK (id = public.hira_current_user_id());

-- 4.2 opportunities: ACTIVE listings are publicly readable; creators manage their own native postings
DROP POLICY IF EXISTS opportunities_public_or_owner_select ON public.opportunities;
CREATE POLICY opportunities_public_or_owner_select ON public.opportunities
  FOR SELECT TO hira_app
  USING (
    status = 'ACTIVE'
    OR creator_id = public.hira_current_user_id()
  );

DROP POLICY IF EXISTS opportunities_creator_insert ON public.opportunities;
CREATE POLICY opportunities_creator_insert ON public.opportunities
  FOR INSERT TO hira_app
  WITH CHECK (
    creator_id = public.hira_current_user_id()
    AND origin = 'NATIVE'
  );

DROP POLICY IF EXISTS opportunities_creator_update ON public.opportunities;
CREATE POLICY opportunities_creator_update ON public.opportunities
  FOR UPDATE TO hira_app
  USING (creator_id = public.hira_current_user_id())
  WITH CHECK (creator_id = public.hira_current_user_id());

DROP POLICY IF EXISTS opportunities_creator_delete ON public.opportunities;
CREATE POLICY opportunities_creator_delete ON public.opportunities
  FOR DELETE TO hira_app
  USING (creator_id = public.hira_current_user_id());

-- 4.3 invoices: creator, recipient wallet, or scoped public checkout slug
DROP POLICY IF EXISTS invoices_party_or_slug_select ON public.invoices;
CREATE POLICY invoices_party_or_slug_select ON public.invoices
  FOR SELECT TO hira_app
  USING (
    creator_id = public.hira_current_user_id()
    OR (
      public.hira_current_wallet() IS NOT NULL
      AND lower(recipient_address) = public.hira_current_wallet()
    )
    OR (
      public.hira_current_invoice_slug() IS NOT NULL
      AND slug = public.hira_current_invoice_slug()
    )
  );

DROP POLICY IF EXISTS invoices_creator_insert ON public.invoices;
CREATE POLICY invoices_creator_insert ON public.invoices
  FOR INSERT TO hira_app
  WITH CHECK (creator_id = public.hira_current_user_id());

DROP POLICY IF EXISTS invoices_creator_update ON public.invoices;
CREATE POLICY invoices_creator_update ON public.invoices
  FOR UPDATE TO hira_app
  USING (creator_id = public.hira_current_user_id())
  WITH CHECK (creator_id = public.hira_current_user_id());

DROP POLICY IF EXISTS invoices_creator_delete ON public.invoices;
CREATE POLICY invoices_creator_delete ON public.invoices
  FOR DELETE TO hira_app
  USING (creator_id = public.hira_current_user_id());

-- 4.4 milestones: inherits visibility/ownership from parent invoice
DROP POLICY IF EXISTS milestones_parent_invoice_select ON public.milestones;
CREATE POLICY milestones_parent_invoice_select ON public.milestones
  FOR SELECT TO hira_app
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = milestones.invoice_id
        AND (
          i.creator_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND lower(i.recipient_address) = public.hira_current_wallet()
          )
          OR (
            public.hira_current_invoice_slug() IS NOT NULL
            AND i.slug = public.hira_current_invoice_slug()
          )
        )
    )
  );

DROP POLICY IF EXISTS milestones_creator_insert ON public.milestones;
CREATE POLICY milestones_creator_insert ON public.milestones
  FOR INSERT TO hira_app
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = milestones.invoice_id
        AND i.creator_id = public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS milestones_creator_update ON public.milestones;
CREATE POLICY milestones_creator_update ON public.milestones
  FOR UPDATE TO hira_app
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = milestones.invoice_id
        AND i.creator_id = public.hira_current_user_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = milestones.invoice_id
        AND i.creator_id = public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS milestones_creator_delete ON public.milestones;
CREATE POLICY milestones_creator_delete ON public.milestones
  FOR DELETE TO hira_app
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = milestones.invoice_id
        AND i.creator_id = public.hira_current_user_id()
    )
  );

-- 4.5 payment_attempts: sender wallet, invoice creator/recipient, or scoped checkout slug
DROP POLICY IF EXISTS payment_attempts_party_or_slug_select ON public.payment_attempts;
CREATE POLICY payment_attempts_party_or_slug_select ON public.payment_attempts
  FOR SELECT TO hira_app
  USING (
    (
      public.hira_current_wallet() IS NOT NULL
      AND lower(sender_address) = public.hira_current_wallet()
    )
    OR EXISTS (
      SELECT 1
      FROM public.milestones m
      JOIN public.invoices i ON i.id = m.invoice_id
      WHERE m.id = payment_attempts.milestone_id
        AND (
          i.creator_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND lower(i.recipient_address) = public.hira_current_wallet()
          )
          OR (
            public.hira_current_invoice_slug() IS NOT NULL
            AND i.slug = public.hira_current_invoice_slug()
          )
        )
    )
  );

DROP POLICY IF EXISTS payment_attempts_checkout_or_creator_insert ON public.payment_attempts;
CREATE POLICY payment_attempts_checkout_or_creator_insert ON public.payment_attempts
  FOR INSERT TO hira_app
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.milestones m
      JOIN public.invoices i ON i.id = m.invoice_id
      WHERE m.id = payment_attempts.milestone_id
        AND (
          i.creator_id = public.hira_current_user_id()
          OR (
            public.hira_current_invoice_slug() IS NOT NULL
            AND i.slug = public.hira_current_invoice_slug()
          )
        )
    )
  );

DROP POLICY IF EXISTS payment_attempts_party_update ON public.payment_attempts;
CREATE POLICY payment_attempts_party_update ON public.payment_attempts
  FOR UPDATE TO hira_app
  USING (
    (
      public.hira_current_wallet() IS NOT NULL
      AND lower(sender_address) = public.hira_current_wallet()
    )
    OR EXISTS (
      SELECT 1
      FROM public.milestones m
      JOIN public.invoices i ON i.id = m.invoice_id
      WHERE m.id = payment_attempts.milestone_id
        AND i.creator_id = public.hira_current_user_id()
    )
  )
  WITH CHECK (
    (
      public.hira_current_wallet() IS NOT NULL
      AND lower(sender_address) = public.hira_current_wallet()
    )
    OR EXISTS (
      SELECT 1
      FROM public.milestones m
      JOIN public.invoices i ON i.id = m.invoice_id
      WHERE m.id = payment_attempts.milestone_id
        AND i.creator_id = public.hira_current_user_id()
    )
  );

-- 4.6 submissions: strictly talent owner or parent opportunity creator (protects encrypted master_ciphertext)
DROP POLICY IF EXISTS submissions_talent_or_opp_creator_select ON public.submissions;
CREATE POLICY submissions_talent_or_opp_creator_select ON public.submissions
  FOR SELECT TO hira_app
  USING (
    talent_id = public.hira_current_user_id()
    OR EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = submissions.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS submissions_talent_insert ON public.submissions;
CREATE POLICY submissions_talent_insert ON public.submissions
  FOR INSERT TO hira_app
  WITH CHECK (talent_id = public.hira_current_user_id());

DROP POLICY IF EXISTS submissions_talent_or_opp_creator_update ON public.submissions;
CREATE POLICY submissions_talent_or_opp_creator_update ON public.submissions
  FOR UPDATE TO hira_app
  USING (
    talent_id = public.hira_current_user_id()
    OR EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = submissions.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
  )
  WITH CHECK (
    talent_id = public.hira_current_user_id()
    OR EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = submissions.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS submissions_talent_delete ON public.submissions;
CREATE POLICY submissions_talent_delete ON public.submissions
  FOR DELETE TO hira_app
  USING (talent_id = public.hira_current_user_id());

-- 4.7 proposals: strictly talent owner or parent opportunity creator
DROP POLICY IF EXISTS proposals_talent_or_opp_creator_select ON public.proposals;
CREATE POLICY proposals_talent_or_opp_creator_select ON public.proposals
  FOR SELECT TO hira_app
  USING (
    talent_id = public.hira_current_user_id()
    OR EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = proposals.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS proposals_talent_insert ON public.proposals;
CREATE POLICY proposals_talent_insert ON public.proposals
  FOR INSERT TO hira_app
  WITH CHECK (talent_id = public.hira_current_user_id());

DROP POLICY IF EXISTS proposals_talent_or_opp_creator_update ON public.proposals;
CREATE POLICY proposals_talent_or_opp_creator_update ON public.proposals
  FOR UPDATE TO hira_app
  USING (
    talent_id = public.hira_current_user_id()
    OR EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = proposals.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
  )
  WITH CHECK (
    talent_id = public.hira_current_user_id()
    OR EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = proposals.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS proposals_talent_delete ON public.proposals;
CREATE POLICY proposals_talent_delete ON public.proposals
  FOR DELETE TO hira_app
  USING (talent_id = public.hira_current_user_id());

-- 4.8 agent_api_keys: strictly owner-only access (protects key_hash & scopes)
DROP POLICY IF EXISTS agent_api_keys_owner_select ON public.agent_api_keys;
CREATE POLICY agent_api_keys_owner_select ON public.agent_api_keys
  FOR SELECT TO hira_app
  USING (user_id = public.hira_current_user_id());

DROP POLICY IF EXISTS agent_api_keys_owner_insert ON public.agent_api_keys;
CREATE POLICY agent_api_keys_owner_insert ON public.agent_api_keys
  FOR INSERT TO hira_app
  WITH CHECK (user_id = public.hira_current_user_id());

DROP POLICY IF EXISTS agent_api_keys_owner_update ON public.agent_api_keys;
CREATE POLICY agent_api_keys_owner_update ON public.agent_api_keys
  FOR UPDATE TO hira_app
  USING (user_id = public.hira_current_user_id())
  WITH CHECK (user_id = public.hira_current_user_id());

DROP POLICY IF EXISTS agent_api_keys_owner_delete ON public.agent_api_keys;
CREATE POLICY agent_api_keys_owner_delete ON public.agent_api_keys
  FOR DELETE TO hira_app
  USING (user_id = public.hira_current_user_id());
