-- 안 낸 숙제 알림 추가: 매일 저녁 7시·9시 (기존 오후 5시 알림은 그대로)
-- (서버 함수 notify를 먼저 새 버전으로 올린 뒤 실행하세요)
select cron.unschedule('fw-hw-remind-19') where exists (select 1 from cron.job where jobname='fw-hw-remind-19');
select cron.schedule('fw-hw-remind-19', '0 10 * * *',  -- 10:00 UTC = 19:00 KST
$$ select net.http_post(
     url := 'https://ltvejlubynybtladghkm.supabase.co/functions/v1/notify',
     headers := '{"Content-Type":"application/json","apikey":"sb_publishable_3trcVQfRXg5HONzqdS2jkg_KyWlV73k"}'::jsonb,
     body := '{"op":"remind","slot":"19"}'::jsonb) $$);
select cron.unschedule('fw-hw-remind-21') where exists (select 1 from cron.job where jobname='fw-hw-remind-21');
select cron.schedule('fw-hw-remind-21', '0 12 * * *',  -- 12:00 UTC = 21:00 KST
$$ select net.http_post(
     url := 'https://ltvejlubynybtladghkm.supabase.co/functions/v1/notify',
     headers := '{"Content-Type":"application/json","apikey":"sb_publishable_3trcVQfRXg5HONzqdS2jkg_KyWlV73k"}'::jsonb,
     body := '{"op":"remind","slot":"21"}'::jsonb) $$);
select jobname,schedule,active from cron.job order by jobname;
