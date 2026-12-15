REVOKE EXECUTE ON FUNCTION public.restore_deleted(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_deleted(bigint) TO authenticated, service_role;