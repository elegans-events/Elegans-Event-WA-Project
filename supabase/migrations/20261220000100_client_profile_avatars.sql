ALTER TABLE public.customer_profiles
  ADD COLUMN avatar_url text;

GRANT UPDATE (avatar_url)
  ON public.customer_profiles TO authenticated;

DROP POLICY IF EXISTS storage_avatars_select ON storage.objects;
CREATE POLICY storage_avatars_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      public.current_staff_active()
      OR (
        (storage.foldername(name))[1] = auth.uid()::text
        AND EXISTS (
          SELECT 1
          FROM public.customer_profiles
          WHERE id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS storage_avatars_owner_write ON storage.objects;
CREATE POLICY storage_avatars_owner_write ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (
      public.current_staff_active()
      OR EXISTS (
        SELECT 1
        FROM public.customer_profiles
        WHERE id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS storage_avatars_owner_update ON storage.objects;
CREATE POLICY storage_avatars_owner_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (
      public.current_staff_active()
      OR EXISTS (
        SELECT 1
        FROM public.customer_profiles
        WHERE id = auth.uid()
      )
    )
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (
      public.current_staff_active()
      OR EXISTS (
        SELECT 1
        FROM public.customer_profiles
        WHERE id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS storage_avatars_owner_delete ON storage.objects;
CREATE POLICY storage_avatars_owner_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (
      public.current_staff_active()
      OR EXISTS (
        SELECT 1
        FROM public.customer_profiles
        WHERE id = auth.uid()
      )
    )
  );
