-- supabase/migrations/20261129_security_hardening_and_atomic_registration.sql
-- Hardening migration:
-- 1. Pin search_path on SECURITY DEFINER trigger function handle_new_event_registration()
-- 2. Reschedule event reminders pg_cron job using Supabase Vault secrets instead of request.headers
-- 3. Normalize RLS role checks to LOWER(profiles.role) across events, event_registrations, event_access, event_reminders
-- 4. Add atomic public.register_for_event(...) RPC to eliminate capacity race conditions

-- ============================================================================
-- 1. Harden SECURITY DEFINER trigger function with explicit search_path
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_event_registration()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event RECORD;
  v_remind_7d TIMESTAMPTZ;
  v_remind_3d TIMESTAMPTZ;
  v_remind_2h TIMESTAMPTZ;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  -- Obtener datos y fecha de inicio del evento
  SELECT starts_at INTO v_event
  FROM public.events
  WHERE id = NEW.event_id;

  IF v_event.starts_at IS NOT NULL THEN
    -- 1. Calcular 7 días antes a las 09:00 AM (Hora Perú / UTC-5)
    v_remind_7d := ((v_event.starts_at AT TIME ZONE 'America/Lima' - INTERVAL '7 days')::date + TIME '09:00:00') AT TIME ZONE 'America/Lima';

    -- 2. Calcular 3 días antes a las 09:00 AM (Hora Perú / UTC-5)
    v_remind_3d := ((v_event.starts_at AT TIME ZONE 'America/Lima' - INTERVAL '3 days')::date + TIME '09:00:00') AT TIME ZONE 'America/Lima';

    -- 3. Calcular 2 horas antes de la hora exacta de inicio del evento
    v_remind_2h := v_event.starts_at - INTERVAL '2 hours';

    -- Insertar recordatorio de 7 días si la fecha es estrictamente futura
    IF v_remind_7d > v_now THEN
      INSERT INTO public.event_reminders (
        registration_id, event_id, email, name, reminder_date, reminder_type, status
      ) VALUES (
        NEW.id, NEW.event_id, NEW.email, NEW.name, v_remind_7d, '7_days', 'pending'
      );
    END IF;

    -- Insertar recordatorio de 3 días si la fecha es estrictamente futura
    IF v_remind_3d > v_now THEN
      INSERT INTO public.event_reminders (
        registration_id, event_id, email, name, reminder_date, reminder_type, status
      ) VALUES (
        NEW.id, NEW.event_id, NEW.email, NEW.name, v_remind_3d, '3_days', 'pending'
      );
    END IF;

    -- Insertar recordatorio de 2 horas si la fecha es estrictamente futura
    IF v_remind_2h > v_now THEN
      INSERT INTO public.event_reminders (
        registration_id, event_id, email, name, reminder_date, reminder_type, status
      ) VALUES (
        NEW.id, NEW.event_id, NEW.email, NEW.name, v_remind_2h, '2_hours', 'pending'
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. Reschedule pg_cron job using Supabase Vault secrets
-- ============================================================================
-- Required Vault secrets in vault.decrypted_secrets:
--   - 'project_url'      : Base URL of the Supabase project (e.g., https://<ref>.supabase.co)
--   - 'service_role_key' : Service role key used in Authorization Bearer header
--   - 'cron_secret'      : (Optional) Dedicated CRON_SECRET sent in x-cron-secret header
--
-- Example setup in SQL Editor:
--   SELECT vault.create_secret('https://<ref>.supabase.co', 'project_url');
--   SELECT vault.create_secret('<service_role_key>', 'service_role_key');
--   SELECT vault.create_secret('<cron_secret>', 'cron_secret');
DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    -- Remove legacy / previous jobs if present
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-event-reminders-job') THEN
      PERFORM cron.unschedule('process-event-reminders-job');
    END IF;

    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-event-reminders-hourly') THEN
      PERFORM cron.unschedule('process-event-reminders-hourly');
    END IF;

    -- Schedule hardened job if pg_net and vault are available
    IF to_regnamespace('net') IS NOT NULL AND to_regclass('vault.decrypted_secrets') IS NOT NULL THEN
      PERFORM cron.schedule(
        'process-event-reminders-hourly',
        '*/30 * * * *',
        $cron$
        SELECT
          net.http_post(
            url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1)
                   || '/functions/v1/process-event-reminders',
            headers := jsonb_strip_nulls(
              jsonb_build_object(
                'Content-Type', 'application/json',
                'Authorization', CASE
                  WHEN EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'service_role_key')
                  THEN 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
                  ELSE NULL
                END,
                'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
              )
            ),
            body := '{}'::jsonb
          ) AS request_id
        WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'project_url')
          AND (
            EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'service_role_key')
            OR EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret')
          );
        $cron$
      );
    END IF;
  END IF;
END $$;

-- ============================================================================
-- 3. Normalize RLS policies to use LOWER(profiles.role) consistently
-- ============================================================================

-- 3.1 public.events
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and editors can view all events" ON public.events;
CREATE POLICY "Admins and editors can view all events"
  ON public.events FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

DROP POLICY IF EXISTS "Admins and editors can create events" ON public.events;
CREATE POLICY "Admins and editors can create events"
  ON public.events FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

DROP POLICY IF EXISTS "Admins and editors can update events" ON public.events;
CREATE POLICY "Admins and editors can update events"
  ON public.events FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND (
        LOWER(profiles.role) = 'admin'
        OR (LOWER(profiles.role) = 'editor' AND (events.created_by = auth.uid() OR events.created_by IS NULL))
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND (
        LOWER(profiles.role) = 'admin'
        OR (LOWER(profiles.role) = 'editor' AND (events.created_by = auth.uid() OR events.created_by IS NULL))
      )
    )
  );

DROP POLICY IF EXISTS "Admins and creators can delete events" ON public.events;
CREATE POLICY "Admins and creators can delete events"
  ON public.events FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND (
        LOWER(profiles.role) = 'admin'
        OR (LOWER(profiles.role) = 'editor' AND events.created_by = auth.uid())
      )
    )
  );

-- 3.2 public.event_registrations
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and editors can view registrations" ON public.event_registrations;
CREATE POLICY "Admins and editors can view registrations"
  ON public.event_registrations FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

DROP POLICY IF EXISTS "Admins and editors can update registrations" ON public.event_registrations;
CREATE POLICY "Admins and editors can update registrations"
  ON public.event_registrations FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

-- 3.3 public.event_access
ALTER TABLE public.event_access ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and editors can view event access" ON public.event_access;
CREATE POLICY "Admins and editors can view event access"
  ON public.event_access FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

DROP POLICY IF EXISTS "Admins and editors can insert event access" ON public.event_access;
CREATE POLICY "Admins and editors can insert event access"
  ON public.event_access FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

DROP POLICY IF EXISTS "Admins and editors can update event access" ON public.event_access;
CREATE POLICY "Admins and editors can update event access"
  ON public.event_access FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

DROP POLICY IF EXISTS "Admins and editors can delete event access" ON public.event_access;
CREATE POLICY "Admins and editors can delete event access"
  ON public.event_access FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

-- 3.4 public.event_reminders
ALTER TABLE public.event_reminders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view event reminders" ON public.event_reminders;
CREATE POLICY "Admins can view event reminders"
  ON public.event_reminders FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) = 'admin'
    )
  );

-- ============================================================================
-- 4. Atomic event registration RPC (prevents capacity overbooking race condition)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.register_for_event(
  p_event_id UUID,
  p_name TEXT,
  p_email TEXT,
  p_career TEXT DEFAULT NULL,
  p_dni TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_age INTEGER DEFAULT NULL,
  p_occupation TEXT DEFAULT NULL,
  p_interest_reason TEXT DEFAULT NULL,
  p_referral_source TEXT DEFAULT NULL,
  p_is_student_at_location BOOLEAN DEFAULT FALSE,
  p_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event RECORD;
  v_existing_id UUID;
  v_existing_status TEXT;
  v_active_count INTEGER;
  v_normalized_email TEXT;
  v_resolved_user_id UUID;
  v_registration_id UUID;
BEGIN
  v_normalized_email := LOWER(TRIM(COALESCE(p_email, '')));

  IF p_event_id IS NULL OR v_normalized_email = '' OR TRIM(COALESCE(p_name, '')) = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Faltan datos obligatorios para completar la inscripción.',
      'registration_id', NULL
    );
  END IF;

  -- Bloquear la fila del evento para serializar el conteo de cupos
  SELECT id, capacity, status
  INTO v_event
  FROM public.events
  WHERE id = p_event_id
  FOR UPDATE;

  IF NOT FOUND OR v_event.status IS DISTINCT FROM 'published' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'El evento no existe o fue deshabilitado.',
      'registration_id', NULL
    );
  END IF;

  -- Verificar si ya existe inscripción previa para este evento y correo
  SELECT id, status
  INTO v_existing_id, v_existing_status
  FROM public.event_registrations
  WHERE event_id = p_event_id
    AND LOWER(email) = v_normalized_email
  LIMIT 1;

  IF v_existing_id IS NOT NULL AND v_existing_status IN ('registered', 'attended') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Este correo ya está inscrito en el evento.',
      'registration_id', NULL
    );
  END IF;

  -- Contar únicamente inscripciones activas (registered / attended)
  SELECT COUNT(*)
  INTO v_active_count
  FROM public.event_registrations
  WHERE event_id = p_event_id
    AND status IN ('registered', 'attended');

  IF v_event.capacity IS NOT NULL AND v_active_count >= v_event.capacity THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'El evento ya no tiene cupos disponibles.',
      'registration_id', NULL
    );
  END IF;

  -- Derivar siempre el user_id del JWT autenticado (evitar spoofing por clientes anon)
  v_resolved_user_id := auth.uid();

  IF v_existing_id IS NOT NULL AND v_existing_status = 'cancelled' THEN
    UPDATE public.event_registrations
    SET
      status = 'registered',
      user_id = COALESCE(v_resolved_user_id, user_id),
      name = TRIM(p_name),
      email = v_normalized_email,
      career = p_career,
      dni = p_dni,
      phone = p_phone,
      age = p_age,
      occupation = p_occupation,
      interest_reason = p_interest_reason,
      referral_source = p_referral_source,
      is_student_at_location = COALESCE(p_is_student_at_location, FALSE)
    WHERE id = v_existing_id
    RETURNING id INTO v_registration_id;
  ELSE
    INSERT INTO public.event_registrations (
      event_id,
      user_id,
      name,
      email,
      career,
      dni,
      phone,
      age,
      occupation,
      interest_reason,
      referral_source,
      is_student_at_location
    ) VALUES (
      p_event_id,
      v_resolved_user_id,
      TRIM(p_name),
      v_normalized_email,
      p_career,
      p_dni,
      p_phone,
      p_age,
      p_occupation,
      p_interest_reason,
      p_referral_source,
      COALESCE(p_is_student_at_location, FALSE)
    )
    RETURNING id INTO v_registration_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'error', NULL,
    'registration_id', v_registration_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_for_event(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, BOOLEAN, UUID
) TO anon, authenticated;
