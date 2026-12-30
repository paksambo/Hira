-- Hira PostgreSQL Row-Level Security (RLS) Policy Migration
-- Idempotent: safe to re-run on any Neon branch / environment.
--
-- Architecture:
--   1. Creates a restricted NOLOGIN NOBYPASSRLS role (`hira_app`) and grants it
--      membership to CURRENT_USER (e.g. `neondb_owner`) so application transactions
--      drop privileges via `SET LOCAL ROLE hira_app`.
--   2. Revokes default schema/table/sequence/function privileges from PUBLIC and
--      grants least-privilege table access to `hira_app`.
--   3. Enables AND forces RLS across all 16 public tables.
--   4. Scopes every policy to `hira_app` using transaction-local session variables:
--        - `app.current_user_id`  (authenticated Hira user.id)
--        - `app.current_wallet`   (lowercase EVM wallet address)
--        - `app.current_email`    (lowercase authenticated email)
--        - `app.invoice_slug`     (checkout slug for `/pay/[slug]` flows)
--        - `app.escrow_id`        (scoped escrow contract id for on-chain sync)
--        - `app.access_mode`      (`standard` | `checkout_settlement` | `escrow_sync` | `escrow_arbiter` | `internal_monitoring`)
--        - `app.internal_role`    (verified internal RBAC role)
--   5. Protects immutable security columns via BEFORE UPDATE triggers for `hira_app`.
--   6. Exposes minimal, caller-verified SECURITY DEFINER helper functions (with
--      pinned search_path) for cross-party lookups (hirer reputation, bounty
--      preview showcase, hired contact exchange, payer invoice access) without
--      weakening `users`, `submissions`, `proposals`, or `invoices` RLS.
--      `neondb_owner` retains BYPASSRLS strictly for migrations, Privy auth
--      bootstrap, Agent API key hash lookup, Telegram webhooks, and external scrapers.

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

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO hira_app;

-- Least-privilege table grants to hira_app
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM hira_app;
GRANT SELECT, UPDATE ON public.users TO hira_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunities TO hira_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.invoices TO hira_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.milestones TO hira_app;
GRANT SELECT, INSERT, UPDATE ON public.payment_attempts TO hira_app;
GRANT SELECT, INSERT, UPDATE ON public.submissions TO hira_app;
GRANT SELECT, INSERT, UPDATE ON public.proposals TO hira_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_api_keys TO hira_app;
GRANT SELECT, INSERT, UPDATE ON public.internal_members TO hira_app;
GRANT SELECT, INSERT ON public.internal_audit_logs TO hira_app;
GRANT SELECT, INSERT, UPDATE ON public.escrow_contracts TO hira_app;
GRANT SELECT, INSERT, UPDATE ON public.escrow_milestones TO hira_app;
GRANT SELECT, INSERT, UPDATE ON public.escrow_funding_attempts TO hira_app;
GRANT SELECT, INSERT, UPDATE ON public.escrow_disputes TO hira_app;
GRANT SELECT, INSERT ON public.escrow_evidence TO hira_app;
GRANT SELECT, INSERT ON public.escrow_events TO hira_app;

-- 2. Transaction-local RLS context helper functions (SECURITY INVOKER)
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

CREATE OR REPLACE FUNCTION public.hira_current_escrow_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT NULLIF(current_setting('app.escrow_id', true), '');
$$;

CREATE OR REPLACE FUNCTION public.hira_access_mode()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(NULLIF(current_setting('app.access_mode', true), ''), 'standard');
$$;

CREATE OR REPLACE FUNCTION public.hira_current_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT NULLIF(lower(current_setting('app.current_email', true)), '');
$$;

CREATE OR REPLACE FUNCTION public.hira_internal_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT CASE
    WHEN public.hira_access_mode() = 'internal_monitoring'
    THEN NULLIF(upper(current_setting('app.internal_role', true)), '')
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION public.hira_current_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_current_wallet() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_current_email() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_current_invoice_slug() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_current_escrow_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_access_mode() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_internal_role() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.hira_current_user_id() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_current_wallet() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_current_email() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_current_invoice_slug() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_current_escrow_id() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_access_mode() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_internal_role() TO hira_app;

-- 3. Narrow, caller-verified SECURITY DEFINER helpers for cross-party & anti-recursion checks

-- 3.1 Breaks circular RLS recursion so payers can read invoices & milestones they paid.
CREATE OR REPLACE FUNCTION public.hira_wallet_paid_invoice(p_invoice_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    public.hira_current_wallet() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.payment_attempts pa
      JOIN public.milestones m ON m.id = pa.milestone_id
      WHERE m.invoice_id = p_invoice_id
        AND lower(pa.sender_address) = public.hira_current_wallet()
    );
$$;

-- 3.2 Public aggregated hirer reputation (total native bounties & distinct paid bounties,
--     excluding self-dealing). Exposes zero PII or private rows.
CREATE OR REPLACE FUNCTION public.hira_get_hirer_reputation(p_creator_ids text[])
RETURNS TABLE (
  creator_id text,
  total_bounties integer,
  paid_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  WITH target_ids AS (
    SELECT DISTINCT unnest(p_creator_ids) AS cid
  ),
  bounty_totals AS (
    SELECT
      o.creator_id AS cid,
      count(*)::int AS total_bounties
    FROM public.opportunities o
    JOIN target_ids t ON t.cid = o.creator_id
    WHERE o.origin = 'NATIVE'
      AND o.job_type = 'BOUNTY'
    GROUP BY o.creator_id
  ),
  paid_totals AS (
    SELECT
      o.creator_id AS cid,
      count(DISTINCT s.opportunity_id)::int AS paid_count
    FROM public.submissions s
    JOIN public.opportunities o ON o.id = s.opportunity_id
    JOIN target_ids t ON t.cid = o.creator_id
    LEFT JOIN public.users u ON u.id = o.creator_id
    LEFT JOIN public.invoices i ON i.id = s.invoice_id
    WHERE s.status = 'PAID'
      AND s.talent_id IS DISTINCT FROM o.creator_id
      AND (
        i.id IS NULL
        OR u.id IS NULL
        OR lower(i.recipient_address) <> lower(u.wallet_address)
      )
    GROUP BY o.creator_id
  )
  SELECT
    bt.cid AS creator_id,
    bt.total_bounties,
    COALESCE(pt.paid_count, 0)::int AS paid_count
  FROM bounty_totals bt
  LEFT JOIN paid_totals pt ON pt.cid = bt.cid;
$$;

-- 3.3 Bounty submission preview showcase. Never returns master_ciphertext/iv/auth_tag.
--     Wallet address & invoice slug are returned ONLY to the bounty creator or submission owner.
CREATE OR REPLACE FUNCTION public.hira_list_opportunity_submissions(p_opportunity_id text)
RETURNS TABLE (
  id text,
  opportunity_id text,
  talent_id text,
  talent_name text,
  talent_wallet_address text,
  preview_url text,
  preview_summary text,
  proof_sha256 text,
  status text,
  invoice_id text,
  invoice_slug text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    s.id,
    s.opportunity_id,
    s.talent_id,
    u.display_name AS talent_name,
    CASE
      WHEN public.hira_current_user_id() IS NOT NULL
        AND (o.creator_id = public.hira_current_user_id() OR s.talent_id = public.hira_current_user_id())
      THEN u.wallet_address
      ELSE NULL
    END AS talent_wallet_address,
    s.preview_url,
    s.preview_summary,
    s.proof_sha256,
    s.status,
    CASE
      WHEN public.hira_current_user_id() IS NOT NULL
        AND (o.creator_id = public.hira_current_user_id() OR s.talent_id = public.hira_current_user_id())
      THEN s.invoice_id
      ELSE NULL
    END AS invoice_id,
    CASE
      WHEN public.hira_current_user_id() IS NOT NULL
        AND (o.creator_id = public.hira_current_user_id() OR s.talent_id = public.hira_current_user_id())
      THEN i.slug
      ELSE NULL
    END AS invoice_slug,
    s.created_at
  FROM public.submissions s
  JOIN public.opportunities o ON o.id = s.opportunity_id
  JOIN public.users u ON u.id = s.talent_id
  LEFT JOIN public.invoices i ON i.id = s.invoice_id
  WHERE o.id = p_opportunity_id
    AND o.job_type = 'BOUNTY'
    AND (
      o.status = 'ACTIVE'
      OR (public.hira_current_user_id() IS NOT NULL AND o.creator_id = public.hira_current_user_id())
    )
  ORDER BY s.created_at DESC
  LIMIT 100;
$$;

-- 3.4 Submission count for bounty cap enforcement (returns integer count only).
CREATE OR REPLACE FUNCTION public.hira_count_opportunity_submissions(p_opportunity_id text)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(
    (
      SELECT count(*)::int
      FROM public.submissions s
      JOIN public.opportunities o ON o.id = s.opportunity_id
      WHERE o.id = p_opportunity_id
        AND o.job_type = 'BOUNTY'
        AND (
          o.status = 'ACTIVE'
          OR (public.hira_current_user_id() IS NOT NULL AND o.creator_id = public.hira_current_user_id())
        )
    ),
    0
  );
$$;

-- 3.5 Proposal count for contract detail display (returns integer count only).
CREATE OR REPLACE FUNCTION public.hira_count_opportunity_proposals(p_opportunity_id text)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(
    (
      SELECT count(*)::int
      FROM public.proposals p
      JOIN public.opportunities o ON o.id = p.opportunity_id
      WHERE o.id = p_opportunity_id
        AND o.job_type = 'CONTRACT'
        AND (
          o.status = 'ACTIVE'
          OR (public.hira_current_user_id() IS NOT NULL AND o.creator_id = public.hira_current_user_id())
        )
    ),
    0
  );
$$;

-- 3.6 Authorized contract proposals with mutual contact reveal strictly when status = 'HIRED'.
CREATE OR REPLACE FUNCTION public.hira_list_opportunity_proposals(p_opportunity_id text)
RETURNS TABLE (
  id text,
  opportunity_id text,
  talent_id text,
  talent_name text,
  talent_wallet_address text,
  talent_email text,
  talent_telegram text,
  creator_display_name text,
  creator_email text,
  creator_telegram text,
  creator_wallet_address text,
  pitch text,
  portfolio_url text,
  proposed_budget_units text,
  status text,
  invoice_id text,
  invoice_slug text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    p.id,
    p.opportunity_id,
    p.talent_id,
    tu.display_name AS talent_name,
    tu.wallet_address AS talent_wallet_address,
    CASE
      WHEN p.status = 'HIRED' AND o.creator_id = public.hira_current_user_id()
      THEN tu.email
      ELSE NULL
    END AS talent_email,
    CASE
      WHEN p.status = 'HIRED' AND o.creator_id = public.hira_current_user_id()
      THEN tu.telegram_handle
      ELSE NULL
    END AS talent_telegram,
    CASE
      WHEN p.status = 'HIRED' AND p.talent_id = public.hira_current_user_id()
      THEN cu.display_name
      ELSE NULL
    END AS creator_display_name,
    CASE
      WHEN p.status = 'HIRED' AND p.talent_id = public.hira_current_user_id()
      THEN cu.email
      ELSE NULL
    END AS creator_email,
    CASE
      WHEN p.status = 'HIRED' AND p.talent_id = public.hira_current_user_id()
      THEN cu.telegram_handle
      ELSE NULL
    END AS creator_telegram,
    CASE
      WHEN p.status = 'HIRED' AND p.talent_id = public.hira_current_user_id()
      THEN cu.wallet_address
      ELSE NULL
    END AS creator_wallet_address,
    p.pitch,
    p.portfolio_url,
    p.proposed_budget_units,
    p.status,
    p.invoice_id,
    i.slug AS invoice_slug,
    p.created_at
  FROM public.proposals p
  JOIN public.opportunities o ON o.id = p.opportunity_id
  JOIN public.users tu ON tu.id = p.talent_id
  LEFT JOIN public.users cu ON cu.id = o.creator_id
  LEFT JOIN public.invoices i ON i.id = p.invoice_id
  WHERE o.id = p_opportunity_id
    AND o.job_type = 'CONTRACT'
    AND public.hira_current_user_id() IS NOT NULL
    AND (
      o.creator_id = public.hira_current_user_id()
      OR p.talent_id = public.hira_current_user_id()
    )
  ORDER BY p.created_at DESC;
$$;

-- 3.7 Counterparty payout profile for opportunity creator during winner selection or contract hiring.
--     Strictly verifies caller owns the opportunity AND talent submitted/proposed on it.
CREATE OR REPLACE FUNCTION public.hira_get_counterparty_payout_profile(
  p_opportunity_id text,
  p_talent_id text
)
RETURNS TABLE (
  id text,
  display_name text,
  wallet_address text,
  default_payout_chain_id integer,
  default_payout_token text,
  email text,
  telegram_handle text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    u.id,
    u.display_name,
    u.wallet_address,
    u.default_payout_chain_id,
    u.default_payout_token,
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM public.proposals pr
        WHERE pr.opportunity_id = o.id
          AND pr.talent_id = u.id
      )
      THEN u.email
      ELSE NULL
    END AS email,
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM public.proposals pr
        WHERE pr.opportunity_id = o.id
          AND pr.talent_id = u.id
      )
      THEN u.telegram_handle
      ELSE NULL
    END AS telegram_handle
  FROM public.opportunities o
  JOIN public.users u ON u.id = p_talent_id
  WHERE o.id = p_opportunity_id
    AND o.origin = 'NATIVE'
    AND public.hira_current_user_id() IS NOT NULL
    AND o.creator_id = public.hira_current_user_id()
    AND (
      EXISTS (
        SELECT 1
        FROM public.proposals pr
        WHERE pr.opportunity_id = o.id
          AND pr.talent_id = u.id
      )
      OR EXISTS (
        SELECT 1
        FROM public.submissions s
        WHERE s.opportunity_id = o.id
          AND s.talent_id = u.id
      )
    )
  LIMIT 1;
$$;

-- 3.8 Anti-self-dealing boolean check without exposing creator's wallet address.
CREATE OR REPLACE FUNCTION public.hira_is_same_wallet_as_opportunity_creator(
  p_opportunity_id text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    public.hira_current_wallet() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.opportunities o
      JOIN public.users u ON u.id = o.creator_id
      WHERE o.id = p_opportunity_id
        AND u.wallet_address IS NOT NULL
        AND lower(u.wallet_address) = public.hira_current_wallet()
    );
$$;

-- 3.9 Settlement notification lookup strictly gated to checkout_settlement + matching invoice slug.
CREATE OR REPLACE FUNCTION public.hira_get_invoice_creator_telegram_chat_id(
  p_invoice_id text
)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.telegram_chat_id
  FROM public.invoices i
  JOIN public.users u ON u.id = i.creator_id
  WHERE public.hira_access_mode() = 'checkout_settlement'
    AND public.hira_current_invoice_slug() IS NOT NULL
    AND i.id = p_invoice_id
    AND i.slug = public.hira_current_invoice_slug()
  LIMIT 1;
$$;

-- 3.10 Boolean existence check for closed/archived native opportunities (zero PII, SSR 404 vs noindex).
CREATE OR REPLACE FUNCTION public.hira_is_closed_native_opportunity(
  p_opportunity_id text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.opportunities o
    WHERE o.id = p_opportunity_id
      AND o.origin = 'NATIVE'
      AND o.status <> 'ACTIVE'
  );
$$;

REVOKE ALL ON FUNCTION public.hira_wallet_paid_invoice(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_get_hirer_reputation(text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_list_opportunity_submissions(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_count_opportunity_submissions(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_count_opportunity_proposals(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_list_opportunity_proposals(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_get_counterparty_payout_profile(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_is_same_wallet_as_opportunity_creator(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_get_invoice_creator_telegram_chat_id(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_is_closed_native_opportunity(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.hira_wallet_paid_invoice(text) TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_get_hirer_reputation(text[]) TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_list_opportunity_submissions(text) TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_count_opportunity_submissions(text) TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_count_opportunity_proposals(text) TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_list_opportunity_proposals(text) TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_get_counterparty_payout_profile(text, text) TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_is_same_wallet_as_opportunity_creator(text) TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_get_invoice_creator_telegram_chat_id(text) TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_is_closed_native_opportunity(text) TO hira_app;

-- 4. Column-immutability triggers for `hira_app` (defense-in-depth against column tampering)
CREATE OR REPLACE FUNCTION public.hira_guard_users_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.privy_user_id IS DISTINCT FROM OLD.privy_user_id
       OR NEW.wallet_address IS DISTINCT FROM OLD.wallet_address
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable user identity fields'
        USING ERRCODE = '42501';
    END IF;
    -- Allow users to clear telegram_chat_id (disconnect), but never bind an arbitrary chat ID.
    IF NEW.telegram_chat_id IS NOT NULL
       AND NEW.telegram_chat_id IS DISTINCT FROM OLD.telegram_chat_id THEN
      RAISE EXCEPTION 'hira_app cannot directly assign telegram_chat_id'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_protect_identity_columns ON public.users;
CREATE TRIGGER trg_users_protect_identity_columns
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_users_update();

CREATE OR REPLACE FUNCTION public.hira_guard_submissions_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
       OR NEW.talent_id IS DISTINCT FROM OLD.talent_id
       OR NEW.preview_url IS DISTINCT FROM OLD.preview_url
       OR NEW.preview_summary IS DISTINCT FROM OLD.preview_summary
       OR NEW.master_ciphertext IS DISTINCT FROM OLD.master_ciphertext
       OR NEW.master_iv IS DISTINCT FROM OLD.master_iv
       OR NEW.master_auth_tag IS DISTINCT FROM OLD.master_auth_tag
       OR NEW.proof_sha256 IS DISTINCT FROM OLD.proof_sha256
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable submission deliverable fields'
        USING ERRCODE = '42501';
    END IF;
    IF public.hira_access_mode() = 'checkout_settlement'
       AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
      RAISE EXCEPTION 'checkout_settlement may only update submission status'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_submissions_protect_immutable_fields ON public.submissions;
CREATE TRIGGER trg_submissions_protect_immutable_fields
  BEFORE UPDATE ON public.submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_submissions_update();

CREATE OR REPLACE FUNCTION public.hira_guard_proposals_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
       OR NEW.talent_id IS DISTINCT FROM OLD.talent_id
       OR NEW.pitch IS DISTINCT FROM OLD.pitch
       OR NEW.portfolio_url IS DISTINCT FROM OLD.portfolio_url
       OR NEW.proposed_budget_units IS DISTINCT FROM OLD.proposed_budget_units
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable proposal fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proposals_protect_immutable_fields ON public.proposals;
CREATE TRIGGER trg_proposals_protect_immutable_fields
  BEFORE UPDATE ON public.proposals
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_proposals_update();

CREATE OR REPLACE FUNCTION public.hira_guard_agent_api_keys_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.key_prefix IS DISTINCT FROM OLD.key_prefix
       OR NEW.key_hash IS DISTINCT FROM OLD.key_hash
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable agent API key fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_agent_api_keys_protect_immutable_fields ON public.agent_api_keys;
CREATE TRIGGER trg_agent_api_keys_protect_immutable_fields
  BEFORE UPDATE ON public.agent_api_keys
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_agent_api_keys_update();

CREATE OR REPLACE FUNCTION public.hira_guard_invoices_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.creator_id IS DISTINCT FROM OLD.creator_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable invoice identity fields'
        USING ERRCODE = '42501';
    END IF;
    IF public.hira_access_mode() = 'checkout_settlement'
       AND OLD.creator_id IS DISTINCT FROM public.hira_current_user_id() THEN
      IF NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
         OR NEW.mode IS DISTINCT FROM OLD.mode
         OR NEW.payment_type IS DISTINCT FROM OLD.payment_type
         OR NEW.title IS DISTINCT FROM OLD.title
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.recipient_address IS DISTINCT FROM OLD.recipient_address
         OR NEW.target_chain_id IS DISTINCT FROM OLD.target_chain_id
         OR NEW.target_token_address IS DISTINCT FROM OLD.target_token_address
         OR NEW.target_token_symbol IS DISTINCT FROM OLD.target_token_symbol
         OR NEW.target_token_decimals IS DISTINCT FROM OLD.target_token_decimals
         OR NEW.total_amount_units IS DISTINCT FROM OLD.total_amount_units
         OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
        RAISE EXCEPTION 'checkout_settlement may only update invoice status'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_protect_immutable_fields ON public.invoices;
CREATE TRIGGER trg_invoices_protect_immutable_fields
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_invoices_update();

CREATE OR REPLACE FUNCTION public.hira_guard_milestones_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
       OR NEW.sequence_order IS DISTINCT FROM OLD.sequence_order THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable milestone identity fields'
        USING ERRCODE = '42501';
    END IF;
    IF public.hira_access_mode() = 'checkout_settlement' THEN
      IF NEW.title IS DISTINCT FROM OLD.title
         OR NEW.amount_units IS DISTINCT FROM OLD.amount_units
         OR NEW.handover_ciphertext IS DISTINCT FROM OLD.handover_ciphertext
         OR NEW.handover_iv IS DISTINCT FROM OLD.handover_iv
         OR NEW.handover_auth_tag IS DISTINCT FROM OLD.handover_auth_tag THEN
        RAISE EXCEPTION 'checkout_settlement may only update milestone status and unlocked_at'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_milestones_protect_immutable_fields ON public.milestones;
CREATE TRIGGER trg_milestones_protect_immutable_fields
  BEFORE UPDATE ON public.milestones
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_milestones_update();

CREATE OR REPLACE FUNCTION public.hira_guard_payment_attempts_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.source_tx_hash IS DISTINCT FROM OLD.source_tx_hash THEN
      RAISE EXCEPTION 'hira_app cannot mutate payment attempt id or source_tx_hash'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_attempts_protect_immutable_fields ON public.payment_attempts;
CREATE TRIGGER trg_payment_attempts_protect_immutable_fields
  BEFORE UPDATE ON public.payment_attempts
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_payment_attempts_update();

REVOKE ALL ON FUNCTION public.hira_guard_users_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_guard_submissions_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_guard_proposals_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_guard_agent_api_keys_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_guard_invoices_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_guard_milestones_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_guard_payment_attempts_update() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.hira_guard_users_update() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_guard_submissions_update() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_guard_proposals_update() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_guard_agent_api_keys_update() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_guard_invoices_update() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_guard_milestones_update() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_guard_payment_attempts_update() TO hira_app;

-- 5. Enable & Force RLS on all 8 tables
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

ALTER TABLE public.internal_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.internal_members FORCE ROW LEVEL SECURITY;

ALTER TABLE public.internal_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.internal_audit_logs FORCE ROW LEVEL SECURITY;

-- 6. Table Policies (`TO hira_app`)

-- 6.1 users: strictly self-read & self-update (protects email, telegram_link_token, privy_user_id)
DROP POLICY IF EXISTS users_self_select ON public.users;
CREATE POLICY users_self_select ON public.users
  FOR SELECT TO hira_app
  USING (id = public.hira_current_user_id());

DROP POLICY IF EXISTS users_self_update ON public.users;
CREATE POLICY users_self_update ON public.users
  FOR UPDATE TO hira_app
  USING (id = public.hira_current_user_id())
  WITH CHECK (id = public.hira_current_user_id());

-- 6.2 opportunities: ACTIVE listings are publicly readable; creators manage their own native postings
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
  USING (
    creator_id = public.hira_current_user_id()
    AND origin = 'NATIVE'
  )
  WITH CHECK (
    creator_id = public.hira_current_user_id()
    AND origin = 'NATIVE'
  );

DROP POLICY IF EXISTS opportunities_creator_delete ON public.opportunities;
CREATE POLICY opportunities_creator_delete ON public.opportunities
  FOR DELETE TO hira_app
  USING (
    creator_id = public.hira_current_user_id()
    AND origin = 'NATIVE'
  );

-- 6.3 invoices: creator, recipient wallet, payer wallet, or scoped public checkout slug
DROP POLICY IF EXISTS invoices_party_or_slug_select ON public.invoices;
CREATE POLICY invoices_party_or_slug_select ON public.invoices
  FOR SELECT TO hira_app
  USING (
    creator_id = public.hira_current_user_id()
    OR (
      public.hira_current_wallet() IS NOT NULL
      AND lower(recipient_address) = public.hira_current_wallet()
    )
    OR public.hira_wallet_paid_invoice(id)
    OR (
      public.hira_current_invoice_slug() IS NOT NULL
      AND slug = public.hira_current_invoice_slug()
    )
  );

DROP POLICY IF EXISTS invoices_creator_insert ON public.invoices;
CREATE POLICY invoices_creator_insert ON public.invoices
  FOR INSERT TO hira_app
  WITH CHECK (
    creator_id = public.hira_current_user_id()
    AND (
      opportunity_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.opportunities o
        WHERE o.id = invoices.opportunity_id
          AND o.creator_id = public.hira_current_user_id()
      )
    )
  );

DROP POLICY IF EXISTS invoices_creator_update ON public.invoices;
DROP POLICY IF EXISTS invoices_creator_or_settlement_update ON public.invoices;
CREATE POLICY invoices_creator_or_settlement_update ON public.invoices
  FOR UPDATE TO hira_app
  USING (
    creator_id = public.hira_current_user_id()
    OR (
      public.hira_access_mode() = 'checkout_settlement'
      AND public.hira_current_invoice_slug() IS NOT NULL
      AND slug = public.hira_current_invoice_slug()
    )
  )
  WITH CHECK (
    (
      creator_id = public.hira_current_user_id()
      AND (
        opportunity_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.opportunities o
          WHERE o.id = invoices.opportunity_id
            AND o.creator_id = public.hira_current_user_id()
        )
      )
    )
    OR (
      public.hira_access_mode() = 'checkout_settlement'
      AND public.hira_current_invoice_slug() IS NOT NULL
      AND slug = public.hira_current_invoice_slug()
    )
  );

DROP POLICY IF EXISTS invoices_creator_delete ON public.invoices;
CREATE POLICY invoices_creator_delete ON public.invoices
  FOR DELETE TO hira_app
  USING (creator_id = public.hira_current_user_id());

-- 6.4 milestones: inherits visibility/ownership from parent invoice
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
          OR public.hira_wallet_paid_invoice(i.id)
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
DROP POLICY IF EXISTS milestones_creator_or_settlement_update ON public.milestones;
CREATE POLICY milestones_creator_or_settlement_update ON public.milestones
  FOR UPDATE TO hira_app
  USING (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = milestones.invoice_id
        AND (
          i.creator_id = public.hira_current_user_id()
          OR (
            public.hira_access_mode() = 'checkout_settlement'
            AND public.hira_current_invoice_slug() IS NOT NULL
            AND i.slug = public.hira_current_invoice_slug()
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = milestones.invoice_id
        AND (
          i.creator_id = public.hira_current_user_id()
          OR (
            public.hira_access_mode() = 'checkout_settlement'
            AND public.hira_current_invoice_slug() IS NOT NULL
            AND i.slug = public.hira_current_invoice_slug()
          )
        )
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

-- 6.5 payment_attempts: read by sender wallet, invoice creator/recipient, or scoped checkout slug;
--     writes strictly gated to verified `checkout_settlement` transitions on the active checkout slug.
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
DROP POLICY IF EXISTS payment_attempts_checkout_insert ON public.payment_attempts;
CREATE POLICY payment_attempts_checkout_insert ON public.payment_attempts
  FOR INSERT TO hira_app
  WITH CHECK (
    public.hira_access_mode() = 'checkout_settlement'
    AND public.hira_current_invoice_slug() IS NOT NULL
    AND public.hira_current_wallet() IS NOT NULL
    AND lower(sender_address) = public.hira_current_wallet()
    AND EXISTS (
      SELECT 1
      FROM public.milestones m
      JOIN public.invoices i ON i.id = m.invoice_id
      WHERE m.id = payment_attempts.milestone_id
        AND i.slug = public.hira_current_invoice_slug()
    )
  );

DROP POLICY IF EXISTS payment_attempts_party_update ON public.payment_attempts;
DROP POLICY IF EXISTS payment_attempts_settlement_update ON public.payment_attempts;
CREATE POLICY payment_attempts_settlement_update ON public.payment_attempts
  FOR UPDATE TO hira_app
  USING (
    public.hira_access_mode() = 'checkout_settlement'
    AND (
      (
        public.hira_current_invoice_slug() IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.milestones m
          JOIN public.invoices i ON i.id = m.invoice_id
          WHERE m.id = payment_attempts.milestone_id
            AND i.slug = public.hira_current_invoice_slug()
        )
      )
      OR (
        status = 'FAILED'
        AND public.hira_current_wallet() IS NOT NULL
        AND lower(sender_address) = public.hira_current_wallet()
      )
    )
  )
  WITH CHECK (
    public.hira_access_mode() = 'checkout_settlement'
    AND public.hira_current_invoice_slug() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.milestones m
      JOIN public.invoices i ON i.id = m.invoice_id
      WHERE m.id = payment_attempts.milestone_id
        AND i.slug = public.hira_current_invoice_slug()
    )
  );

-- 6.6 submissions: strictly talent owner or parent opportunity creator (protects master_ciphertext);
--     only opportunity creator (select-winner) or verified checkout settlement (PAID) can update.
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
    OR (
      public.hira_access_mode() = 'checkout_settlement'
      AND public.hira_current_invoice_slug() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.invoices i
        WHERE i.id = submissions.invoice_id
          AND i.slug = public.hira_current_invoice_slug()
      )
    )
  );

DROP POLICY IF EXISTS submissions_talent_insert ON public.submissions;
CREATE POLICY submissions_talent_insert ON public.submissions
  FOR INSERT TO hira_app
  WITH CHECK (
    talent_id = public.hira_current_user_id()
    AND status = 'SUBMITTED'
    AND invoice_id IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = submissions.opportunity_id
        AND o.origin = 'NATIVE'
        AND o.job_type = 'BOUNTY'
        AND o.status = 'ACTIVE'
        AND o.creator_id IS DISTINCT FROM public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS submissions_talent_or_opp_creator_update ON public.submissions;
DROP POLICY IF EXISTS submissions_opp_creator_or_settlement_update ON public.submissions;
CREATE POLICY submissions_opp_creator_or_settlement_update ON public.submissions
  FOR UPDATE TO hira_app
  USING (
    EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = submissions.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
    OR (
      public.hira_access_mode() = 'checkout_settlement'
      AND public.hira_current_invoice_slug() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.invoices i
        WHERE i.id = submissions.invoice_id
          AND i.slug = public.hira_current_invoice_slug()
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = submissions.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
    OR (
      public.hira_access_mode() = 'checkout_settlement'
      AND public.hira_current_invoice_slug() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.invoices i
        WHERE i.id = submissions.invoice_id
          AND i.slug = public.hira_current_invoice_slug()
      )
    )
  );

DROP POLICY IF EXISTS submissions_talent_delete ON public.submissions;

-- 6.7 proposals: strictly talent owner or parent opportunity creator;
--     only opportunity creator (hire) can update.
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
  WITH CHECK (
    talent_id = public.hira_current_user_id()
    AND status = 'PENDING'
    AND invoice_id IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = proposals.opportunity_id
        AND o.origin = 'NATIVE'
        AND o.job_type = 'CONTRACT'
        AND o.status = 'ACTIVE'
        AND o.creator_id IS DISTINCT FROM public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS proposals_talent_or_opp_creator_update ON public.proposals;
DROP POLICY IF EXISTS proposals_opp_creator_update ON public.proposals;
CREATE POLICY proposals_opp_creator_update ON public.proposals
  FOR UPDATE TO hira_app
  USING (
    EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = proposals.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = proposals.opportunity_id
        AND o.creator_id = public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS proposals_talent_delete ON public.proposals;

-- 6.8 agent_api_keys: strictly owner-only access (protects key_hash & scopes)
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

-- 5. Escrow Tables: Enable & Force RLS + Immutability Triggers
ALTER TABLE public.escrow_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escrow_contracts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.escrow_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escrow_milestones FORCE ROW LEVEL SECURITY;

ALTER TABLE public.escrow_funding_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escrow_funding_attempts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.escrow_disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escrow_disputes FORCE ROW LEVEL SECURITY;

ALTER TABLE public.escrow_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escrow_evidence FORCE ROW LEVEL SECURITY;

ALTER TABLE public.escrow_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escrow_events FORCE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.hira_guard_escrow_contracts_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF public.hira_access_mode() <> 'escrow_sync' THEN
      RAISE EXCEPTION 'hira_app may only update escrow_contracts in escrow_sync mode'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.salt IS DISTINCT FROM OLD.salt
       OR NEW.chain_id IS DISTINCT FROM OLD.chain_id
       OR NEW.payer_user_id IS DISTINCT FROM OLD.payer_user_id
       OR NEW.payer_address IS DISTINCT FROM OLD.payer_address
       OR NEW.payee_address IS DISTINCT FROM OLD.payee_address
       OR NEW.token_address IS DISTINCT FROM OLD.token_address
       OR NEW.token_symbol IS DISTINCT FROM OLD.token_symbol
       OR NEW.token_decimals IS DISTINCT FROM OLD.token_decimals
       OR NEW.total_amount_units IS DISTINCT FROM OLD.total_amount_units
       OR NEW.contract_spec_hash IS DISTINCT FROM OLD.contract_spec_hash
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable escrow_contracts fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_escrow_contracts_protect_immutable_fields ON public.escrow_contracts;
CREATE TRIGGER trg_escrow_contracts_protect_immutable_fields
  BEFORE UPDATE ON public.escrow_contracts
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_escrow_contracts_update();

CREATE OR REPLACE FUNCTION public.hira_guard_escrow_milestones_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.escrow_id IS DISTINCT FROM OLD.escrow_id
       OR NEW.milestone_index IS DISTINCT FROM OLD.milestone_index
       OR NEW.amount_units IS DISTINCT FROM OLD.amount_units
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable escrow_milestones fields'
        USING ERRCODE = '42501';
    END IF;
    IF public.hira_access_mode() <> 'escrow_sync' THEN
      IF NEW.revision_count IS DISTINCT FROM OLD.revision_count
         OR NEW.review_deadline IS DISTINCT FROM OLD.review_deadline
         OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
         OR NEW.settled_at IS DISTINCT FROM OLD.settled_at
         OR NEW.release_tx_hash IS DISTINCT FROM OLD.release_tx_hash THEN
        RAISE EXCEPTION 'hira_app cannot mutate on-chain escrow milestone state outside escrow_sync mode'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status
         AND NOT (
           (OLD.status = 'UNFUNDED' AND NEW.status = 'FUNDING_PENDING')
           OR (OLD.status = 'FUNDING_PENDING' AND NEW.status = 'UNFUNDED')
         ) THEN
        RAISE EXCEPTION 'hira_app may only toggle UNFUNDED/FUNDING_PENDING outside escrow_sync mode'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_escrow_milestones_protect_immutable_fields ON public.escrow_milestones;
CREATE TRIGGER trg_escrow_milestones_protect_immutable_fields
  BEFORE UPDATE ON public.escrow_milestones
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_escrow_milestones_update();

CREATE OR REPLACE FUNCTION public.hira_guard_escrow_disputes_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.escrow_id IS DISTINCT FROM OLD.escrow_id
       OR NEW.milestone_id IS DISTINCT FROM OLD.milestone_id
       OR NEW.opened_by_user_id IS DISTINCT FROM OLD.opened_by_user_id
       OR NEW.opened_by_address IS DISTINCT FROM OLD.opened_by_address
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable escrow_disputes fields'
        USING ERRCODE = '42501';
    END IF;
    IF public.hira_access_mode() <> 'escrow_sync' THEN
      IF NEW.status IS DISTINCT FROM OLD.status
         OR NEW.proposed_payee_bps IS DISTINCT FROM OLD.proposed_payee_bps
         OR NEW.split_proposer_address IS DISTINCT FROM OLD.split_proposer_address
         OR NEW.split_proposal_nonce IS DISTINCT FROM OLD.split_proposal_nonce
         OR NEW.arbiter_ruling_payee_bps IS DISTINCT FROM OLD.arbiter_ruling_payee_bps
         OR NEW.resolve_tx_hash IS DISTINCT FROM OLD.resolve_tx_hash
         OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at THEN
        RAISE EXCEPTION 'hira_app cannot mutate on-chain dispute settlement state outside escrow_sync mode'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_escrow_disputes_protect_immutable_fields ON public.escrow_disputes;
CREATE TRIGGER trg_escrow_disputes_protect_immutable_fields
  BEFORE UPDATE ON public.escrow_disputes
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_escrow_disputes_update();

CREATE OR REPLACE FUNCTION public.hira_guard_escrow_funding_attempts_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.escrow_id IS DISTINCT FROM OLD.escrow_id
       OR NEW.source_tx_hash IS DISTINCT FROM OLD.source_tx_hash
       OR NEW.sender_address IS DISTINCT FROM OLD.sender_address
       OR NEW.source_chain_id IS DISTINCT FROM OLD.source_chain_id
       OR NEW.source_token_address IS DISTINCT FROM OLD.source_token_address
       OR NEW.source_amount_units IS DISTINCT FROM OLD.source_amount_units
       OR NEW.min_amount_out_units IS DISTINCT FROM OLD.min_amount_out_units
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable escrow_funding_attempts fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_escrow_funding_attempts_protect_immutable_fields ON public.escrow_funding_attempts;
CREATE TRIGGER trg_escrow_funding_attempts_protect_immutable_fields
  BEFORE UPDATE ON public.escrow_funding_attempts
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_escrow_funding_attempts_update();

REVOKE ALL ON FUNCTION public.hira_guard_escrow_contracts_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_guard_escrow_milestones_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_guard_escrow_disputes_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hira_guard_escrow_funding_attempts_update() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.hira_guard_escrow_contracts_update() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_guard_escrow_milestones_update() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_guard_escrow_disputes_update() TO hira_app;
GRANT EXECUTE ON FUNCTION public.hira_guard_escrow_funding_attempts_update() TO hira_app;

-- 5.1 escrow_contracts: payer, payee, assigned arbiter wallet, scoped escrow_sync, or arbiter on DISPUTED escrows
DROP POLICY IF EXISTS escrow_contracts_party_select ON public.escrow_contracts;
CREATE POLICY escrow_contracts_party_select ON public.escrow_contracts
  FOR SELECT TO hira_app
  USING (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND id = public.hira_current_escrow_id()
    )
    OR (
      public.hira_access_mode() = 'escrow_arbiter'
      AND status = 'DISPUTED'
    )
    OR payer_user_id = public.hira_current_user_id()
    OR payee_user_id = public.hira_current_user_id()
    OR (
      public.hira_current_wallet() IS NOT NULL
      AND (
        lower(payer_address) = public.hira_current_wallet()
        OR lower(payee_address) = public.hira_current_wallet()
        OR lower(arbiter_address) = public.hira_current_wallet()
      )
    )
  );

DROP POLICY IF EXISTS escrow_contracts_payer_insert ON public.escrow_contracts;
CREATE POLICY escrow_contracts_payer_insert ON public.escrow_contracts
  FOR INSERT TO hira_app
  WITH CHECK (
    payer_user_id = public.hira_current_user_id()
    AND (
      public.hira_current_wallet() IS NULL
      OR lower(payer_address) = public.hira_current_wallet()
    )
    AND status = 'AWAITING_DEPLOYMENT'
    AND funded_amount_units = '0'
    AND released_amount_units = '0'
    AND refunded_amount_units = '0'
  );

DROP POLICY IF EXISTS escrow_contracts_party_update ON public.escrow_contracts;
DROP POLICY IF EXISTS escrow_contracts_sync_update ON public.escrow_contracts;
CREATE POLICY escrow_contracts_sync_update ON public.escrow_contracts
  FOR UPDATE TO hira_app
  USING (
    public.hira_access_mode() = 'escrow_sync'
    AND public.hira_current_escrow_id() IS NOT NULL
    AND id = public.hira_current_escrow_id()
  )
  WITH CHECK (
    public.hira_access_mode() = 'escrow_sync'
    AND public.hira_current_escrow_id() IS NOT NULL
    AND id = public.hira_current_escrow_id()
  );

-- 5.2 escrow_milestones: inherits visibility & write authority from parent escrow_contracts
DROP POLICY IF EXISTS escrow_milestones_party_select ON public.escrow_milestones;
CREATE POLICY escrow_milestones_party_select ON public.escrow_milestones
  FOR SELECT TO hira_app
  USING (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND (
        (public.hira_current_escrow_id() IS NOT NULL AND escrow_id = public.hira_current_escrow_id())
        OR (public.hira_current_escrow_id() IS NULL AND status = 'DELIVERED')
      )
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_milestones.escrow_id
        AND (
          (public.hira_access_mode() = 'escrow_arbiter' AND e.status = 'DISPUTED')
          OR e.payer_user_id = public.hira_current_user_id()
          OR e.payee_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND (
              lower(e.payer_address) = public.hira_current_wallet()
              OR lower(e.payee_address) = public.hira_current_wallet()
              OR lower(e.arbiter_address) = public.hira_current_wallet()
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS escrow_milestones_payer_insert ON public.escrow_milestones;
CREATE POLICY escrow_milestones_payer_insert ON public.escrow_milestones
  FOR INSERT TO hira_app
  WITH CHECK (
    status = 'UNFUNDED'
    AND EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_milestones.escrow_id
        AND e.payer_user_id = public.hira_current_user_id()
    )
  );

DROP POLICY IF EXISTS escrow_milestones_party_update ON public.escrow_milestones;
CREATE POLICY escrow_milestones_party_update ON public.escrow_milestones
  FOR UPDATE TO hira_app
  USING (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND escrow_id = public.hira_current_escrow_id()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_milestones.escrow_id
        AND (
          e.payer_user_id = public.hira_current_user_id()
          OR e.payee_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND (
              lower(e.payer_address) = public.hira_current_wallet()
              OR lower(e.payee_address) = public.hira_current_wallet()
            )
          )
        )
    )
  )
  WITH CHECK (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND escrow_id = public.hira_current_escrow_id()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_milestones.escrow_id
        AND (
          e.payer_user_id = public.hira_current_user_id()
          OR e.payee_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND (
              lower(e.payer_address) = public.hira_current_wallet()
              OR lower(e.payee_address) = public.hira_current_wallet()
            )
          )
        )
    )
  );

-- 5.3 escrow_funding_attempts: sender wallet, parent escrow party, or arbiter on disputed escrow
DROP POLICY IF EXISTS escrow_funding_attempts_party_select ON public.escrow_funding_attempts;
CREATE POLICY escrow_funding_attempts_party_select ON public.escrow_funding_attempts
  FOR SELECT TO hira_app
  USING (
    (
      public.hira_current_wallet() IS NOT NULL
      AND lower(sender_address) = public.hira_current_wallet()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_funding_attempts.escrow_id
        AND (
          (public.hira_access_mode() = 'escrow_arbiter' AND e.status = 'DISPUTED')
          OR e.payer_user_id = public.hira_current_user_id()
          OR e.payee_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND (
              lower(e.payer_address) = public.hira_current_wallet()
              OR lower(e.payee_address) = public.hira_current_wallet()
              OR lower(e.arbiter_address) = public.hira_current_wallet()
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS escrow_funding_attempts_party_insert ON public.escrow_funding_attempts;
CREATE POLICY escrow_funding_attempts_party_insert ON public.escrow_funding_attempts
  FOR INSERT TO hira_app
  WITH CHECK (
    status IN ('SUBMITTED', 'BRIDGING')
    AND EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_funding_attempts.escrow_id
        AND (
          e.payer_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND lower(e.payer_address) = public.hira_current_wallet()
          )
        )
    )
  );

DROP POLICY IF EXISTS escrow_funding_attempts_party_update ON public.escrow_funding_attempts;
CREATE POLICY escrow_funding_attempts_party_update ON public.escrow_funding_attempts
  FOR UPDATE TO hira_app
  USING (
    (
      public.hira_current_wallet() IS NOT NULL
      AND lower(sender_address) = public.hira_current_wallet()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_funding_attempts.escrow_id
        AND (
          e.payer_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND lower(e.payer_address) = public.hira_current_wallet()
          )
        )
    )
  )
  WITH CHECK (
    (
      public.hira_current_wallet() IS NOT NULL
      AND lower(sender_address) = public.hira_current_wallet()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_funding_attempts.escrow_id
        AND (
          e.payer_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND lower(e.payer_address) = public.hira_current_wallet()
          )
        )
    )
  );

-- 5.4 escrow_disputes: payer, payee, assigned/platform arbiter on DISPUTED escrow, or scoped escrow_sync
DROP POLICY IF EXISTS escrow_disputes_party_select ON public.escrow_disputes;
CREATE POLICY escrow_disputes_party_select ON public.escrow_disputes
  FOR SELECT TO hira_app
  USING (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND escrow_id = public.hira_current_escrow_id()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_disputes.escrow_id
        AND (
          (public.hira_access_mode() = 'escrow_arbiter' AND e.status = 'DISPUTED')
          OR e.payer_user_id = public.hira_current_user_id()
          OR e.payee_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND (
              lower(e.payer_address) = public.hira_current_wallet()
              OR lower(e.payee_address) = public.hira_current_wallet()
              OR lower(e.arbiter_address) = public.hira_current_wallet()
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS escrow_disputes_party_insert ON public.escrow_disputes;
CREATE POLICY escrow_disputes_party_insert ON public.escrow_disputes
  FOR INSERT TO hira_app
  WITH CHECK (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND escrow_id = public.hira_current_escrow_id()
    )
    OR (
      status = 'OPEN_NEGOTIATION'
      AND EXISTS (
        SELECT 1
        FROM public.escrow_contracts e
        WHERE e.id = escrow_disputes.escrow_id
          AND (
            e.payer_user_id = public.hira_current_user_id()
            OR e.payee_user_id = public.hira_current_user_id()
            OR (
              public.hira_current_wallet() IS NOT NULL
              AND (
                lower(e.payer_address) = public.hira_current_wallet()
                OR lower(e.payee_address) = public.hira_current_wallet()
              )
            )
          )
      )
    )
  );

DROP POLICY IF EXISTS escrow_disputes_party_update ON public.escrow_disputes;
CREATE POLICY escrow_disputes_party_update ON public.escrow_disputes
  FOR UPDATE TO hira_app
  USING (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND escrow_id = public.hira_current_escrow_id()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_disputes.escrow_id
        AND (
          (public.hira_access_mode() = 'escrow_arbiter' AND e.status = 'DISPUTED')
          OR e.payer_user_id = public.hira_current_user_id()
          OR e.payee_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND (
              lower(e.payer_address) = public.hira_current_wallet()
              OR lower(e.payee_address) = public.hira_current_wallet()
              OR lower(e.arbiter_address) = public.hira_current_wallet()
            )
          )
        )
    )
  )
  WITH CHECK (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND escrow_id = public.hira_current_escrow_id()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_disputes.escrow_id
        AND (
          (public.hira_access_mode() = 'escrow_arbiter' AND e.status = 'DISPUTED')
          OR e.payer_user_id = public.hira_current_user_id()
          OR e.payee_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND (
              lower(e.payer_address) = public.hira_current_wallet()
              OR lower(e.payee_address) = public.hira_current_wallet()
              OR lower(e.arbiter_address) = public.hira_current_wallet()
            )
          )
        )
    )
  );

-- 5.5 escrow_evidence: append-only timeline readable & insertable by escrow parties / arbiter / scoped escrow_sync
DROP POLICY IF EXISTS escrow_evidence_party_select ON public.escrow_evidence;
CREATE POLICY escrow_evidence_party_select ON public.escrow_evidence
  FOR SELECT TO hira_app
  USING (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND escrow_id = public.hira_current_escrow_id()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_evidence.escrow_id
        AND (
          (public.hira_access_mode() = 'escrow_arbiter' AND e.status = 'DISPUTED')
          OR e.payer_user_id = public.hira_current_user_id()
          OR e.payee_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND (
              lower(e.payer_address) = public.hira_current_wallet()
              OR lower(e.payee_address) = public.hira_current_wallet()
              OR lower(e.arbiter_address) = public.hira_current_wallet()
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS escrow_evidence_party_insert ON public.escrow_evidence;
CREATE POLICY escrow_evidence_party_insert ON public.escrow_evidence
  FOR INSERT TO hira_app
  WITH CHECK (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND escrow_id = public.hira_current_escrow_id()
    )
    OR (
      (author_user_id IS NULL OR author_user_id = public.hira_current_user_id())
      AND EXISTS (
        SELECT 1
        FROM public.escrow_contracts e
        WHERE e.id = escrow_evidence.escrow_id
          AND (
            (public.hira_access_mode() = 'escrow_arbiter' AND e.status = 'DISPUTED' AND author_role = 'ARBITER')
            OR e.payer_user_id = public.hira_current_user_id()
            OR e.payee_user_id = public.hira_current_user_id()
            OR (
              public.hira_current_wallet() IS NOT NULL
              AND (
                lower(e.payer_address) = public.hira_current_wallet()
                OR lower(e.payee_address) = public.hira_current_wallet()
                OR lower(e.arbiter_address) = public.hira_current_wallet()
              )
            )
          )
      )
    )
  );

-- 5.6 escrow_events: on-chain event log readable by parties/arbiter; INSERT strictly restricted to scoped escrow_sync
DROP POLICY IF EXISTS escrow_events_party_select ON public.escrow_events;
CREATE POLICY escrow_events_party_select ON public.escrow_events
  FOR SELECT TO hira_app
  USING (
    (
      public.hira_access_mode() = 'escrow_sync'
      AND public.hira_current_escrow_id() IS NOT NULL
      AND escrow_id = public.hira_current_escrow_id()
    )
    OR EXISTS (
      SELECT 1
      FROM public.escrow_contracts e
      WHERE e.id = escrow_events.escrow_id
        AND (
          (public.hira_access_mode() = 'escrow_arbiter' AND e.status = 'DISPUTED')
          OR e.payer_user_id = public.hira_current_user_id()
          OR e.payee_user_id = public.hira_current_user_id()
          OR (
            public.hira_current_wallet() IS NOT NULL
            AND (
              lower(e.payer_address) = public.hira_current_wallet()
              OR lower(e.payee_address) = public.hira_current_wallet()
              OR lower(e.arbiter_address) = public.hira_current_wallet()
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS escrow_events_party_insert ON public.escrow_events;
DROP POLICY IF EXISTS escrow_events_sync_insert ON public.escrow_events;
CREATE POLICY escrow_events_sync_insert ON public.escrow_events
  FOR INSERT TO hira_app
  WITH CHECK (
    public.hira_access_mode() = 'escrow_sync'
    AND public.hira_current_escrow_id() IS NOT NULL
    AND escrow_id = public.hira_current_escrow_id()
  );

-- 6.9 internal_members: self-lookup for active role resolution + scoped RBAC management
DROP POLICY IF EXISTS internal_members_self_select ON public.internal_members;
CREATE POLICY internal_members_self_select ON public.internal_members
  FOR SELECT TO hira_app
  USING (
    (
      status = 'ACTIVE'
      AND (
        user_id = public.hira_current_user_id()
        OR (
          public.hira_current_wallet() IS NOT NULL
          AND wallet_address IS NOT NULL
          AND lower(wallet_address) = public.hira_current_wallet()
        )
        OR (
          public.hira_current_email() IS NOT NULL
          AND email IS NOT NULL
          AND lower(email) = public.hira_current_email()
        )
      )
    )
    OR public.hira_internal_role() IN ('OWNER', 'ADMIN')
  );

DROP POLICY IF EXISTS internal_members_rbac_insert ON public.internal_members;
CREATE POLICY internal_members_rbac_insert ON public.internal_members
  FOR INSERT TO hira_app
  WITH CHECK (
    public.hira_internal_role() = 'OWNER'
    OR (
      public.hira_internal_role() = 'ADMIN'
      AND role IN ('MARKETING', 'BUSINESS', 'GROWTH')
    )
  );

DROP POLICY IF EXISTS internal_members_rbac_update ON public.internal_members;
CREATE POLICY internal_members_rbac_update ON public.internal_members
  FOR UPDATE TO hira_app
  USING (
    public.hira_internal_role() = 'OWNER'
    OR (
      public.hira_internal_role() = 'ADMIN'
      AND role IN ('MARKETING', 'BUSINESS', 'GROWTH')
    )
    OR (
      -- Allows first-login self-binding of user_id on a pre-invited ACTIVE row
      status = 'ACTIVE'
      AND user_id IS NULL
      AND (
        (
          public.hira_current_email() IS NOT NULL
          AND email IS NOT NULL
          AND lower(email) = public.hira_current_email()
        )
        OR (
          public.hira_current_wallet() IS NOT NULL
          AND wallet_address IS NOT NULL
          AND lower(wallet_address) = public.hira_current_wallet()
        )
      )
    )
  )
  WITH CHECK (
    public.hira_internal_role() = 'OWNER'
    OR (
      public.hira_internal_role() = 'ADMIN'
      AND role IN ('MARKETING', 'BUSINESS', 'GROWTH')
    )
    OR (
      status = 'ACTIVE'
      AND user_id = public.hira_current_user_id()
    )
  );

CREATE OR REPLACE FUNCTION public.hira_guard_internal_members_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user = 'hira_app' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'hira_app cannot mutate immutable internal_members identity fields'
        USING ERRCODE = '42501';
    END IF;
    IF public.hira_access_mode() <> 'internal_monitoring' THEN
      IF OLD.user_id IS NOT NULL
         OR NEW.role IS DISTINCT FROM OLD.role
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by
         OR NEW.notes IS DISTINCT FROM OLD.notes
         OR (OLD.email IS NOT NULL AND NEW.email IS DISTINCT FROM OLD.email)
         OR (OLD.wallet_address IS NOT NULL AND NEW.wallet_address IS DISTINCT FROM OLD.wallet_address) THEN
        RAISE EXCEPTION 'hira_app cannot mutate role, status, or bound identity outside internal_monitoring mode'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_internal_members_protect_self_bind ON public.internal_members;
CREATE TRIGGER trg_internal_members_protect_self_bind
  BEFORE UPDATE ON public.internal_members
  FOR EACH ROW
  EXECUTE FUNCTION public.hira_guard_internal_members_update();

REVOKE ALL ON FUNCTION public.hira_guard_internal_members_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hira_guard_internal_members_update() TO hira_app;

-- 6.10 internal_audit_logs: append-only for verified internal roles; read by OWNER/ADMIN or self
DROP POLICY IF EXISTS internal_audit_logs_actor_select ON public.internal_audit_logs;
CREATE POLICY internal_audit_logs_actor_select ON public.internal_audit_logs
  FOR SELECT TO hira_app
  USING (
    actor_user_id = public.hira_current_user_id()
    OR public.hira_internal_role() IN ('OWNER', 'ADMIN')
  );

DROP POLICY IF EXISTS internal_audit_logs_internal_insert ON public.internal_audit_logs;
CREATE POLICY internal_audit_logs_internal_insert ON public.internal_audit_logs
  FOR INSERT TO hira_app
  WITH CHECK (
    public.hira_internal_role() IN ('OWNER', 'ADMIN', 'MARKETING', 'BUSINESS', 'GROWTH')
    AND actor_user_id = public.hira_current_user_id()
    AND actor_role = public.hira_internal_role()
  );

-- 6.11 Scoped internal monitoring read/moderation policies across core tables
DROP POLICY IF EXISTS users_internal_monitoring_select ON public.users;
CREATE POLICY users_internal_monitoring_select ON public.users
  FOR SELECT TO hira_app
  USING (public.hira_internal_role() IN ('OWNER', 'ADMIN', 'MARKETING', 'BUSINESS', 'GROWTH'));

DROP POLICY IF EXISTS opportunities_internal_monitoring_select ON public.opportunities;
CREATE POLICY opportunities_internal_monitoring_select ON public.opportunities
  FOR SELECT TO hira_app
  USING (public.hira_internal_role() IN ('OWNER', 'ADMIN', 'MARKETING', 'GROWTH'));

DROP POLICY IF EXISTS opportunities_internal_moderation_update ON public.opportunities;
CREATE POLICY opportunities_internal_moderation_update ON public.opportunities
  FOR UPDATE TO hira_app
  USING (public.hira_internal_role() IN ('OWNER', 'ADMIN'))
  WITH CHECK (public.hira_internal_role() IN ('OWNER', 'ADMIN'));

DROP POLICY IF EXISTS invoices_internal_monitoring_select ON public.invoices;
CREATE POLICY invoices_internal_monitoring_select ON public.invoices
  FOR SELECT TO hira_app
  USING (public.hira_internal_role() IN ('OWNER', 'ADMIN', 'BUSINESS', 'GROWTH'));

DROP POLICY IF EXISTS milestones_internal_monitoring_select ON public.milestones;
CREATE POLICY milestones_internal_monitoring_select ON public.milestones
  FOR SELECT TO hira_app
  USING (public.hira_internal_role() IN ('OWNER', 'ADMIN', 'BUSINESS', 'GROWTH'));

DROP POLICY IF EXISTS payment_attempts_internal_monitoring_select ON public.payment_attempts;
CREATE POLICY payment_attempts_internal_monitoring_select ON public.payment_attempts
  FOR SELECT TO hira_app
  USING (public.hira_internal_role() IN ('OWNER', 'ADMIN', 'BUSINESS', 'GROWTH'));

DROP POLICY IF EXISTS submissions_internal_monitoring_select ON public.submissions;
CREATE POLICY submissions_internal_monitoring_select ON public.submissions
  FOR SELECT TO hira_app
  USING (public.hira_internal_role() IN ('OWNER', 'GROWTH'));

DROP POLICY IF EXISTS proposals_internal_monitoring_select ON public.proposals;
CREATE POLICY proposals_internal_monitoring_select ON public.proposals
  FOR SELECT TO hira_app
  USING (public.hira_internal_role() IN ('OWNER', 'GROWTH'));

DROP POLICY IF EXISTS agent_api_keys_internal_monitoring_select ON public.agent_api_keys;
CREATE POLICY agent_api_keys_internal_monitoring_select ON public.agent_api_keys
  FOR SELECT TO hira_app
  USING (public.hira_internal_role() IN ('OWNER', 'ADMIN', 'GROWTH'));
