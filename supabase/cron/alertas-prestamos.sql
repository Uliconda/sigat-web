create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notificaciones-prestamos', 'sigat_alertas_url');
select vault.create_secret('<cron-secret>', 'sigat_cron_secret');

select cron.schedule(
  'sigat-alertas-prestamos',
  '0 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'sigat_alertas_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sigat_cron_secret')
    ),
    body := '{"action":"revisar-vencidos"}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
