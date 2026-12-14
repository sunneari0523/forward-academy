-- 단어 알림: 매일 오후 4시·밤 8시(한국 시간)에 오늘 단어 숙제가 남은 학생에게 알림
-- (서버 함수 notify를 먼저 새 버전으로 올린 뒤 실행하세요)
select cron.unschedule('fw-voca-am') where exists (select 1 from cron.job where jobname='fw-voca-am');
select cron.unschedule('fw-voca-pm') where exists (select 1 from cron.job where jobname='fw-voca-pm');
select cron.schedule('fw-voca-am', '0 7 * * *',  -- 07:00 UTC = 16:00 KST
$$ select net.http_post(
     url := 'https://ltvejlubynybtladghkm.supabase.co/functions/v1/notify',
     headers := '{"Content-Type":"application/json","apikey":"sb_publishable_3trcVQfRXg5HONzqdS2jkg_KyWlV73k"}'::jsonb,
     body := '{"op":"voca","slot":"am"}'::jsonb) $$);
select cron.schedule('fw-voca-pm', '0 11 * * *',  -- 11:00 UTC = 20:00 KST
$$ select net.http_post(
     url := 'https://ltvejlubynybtladghkm.supabase.co/functions/v1/notify',
     headers := '{"Content-Type":"application/json","apikey":"sb_publishable_3trcVQfRXg5HONzqdS2jkg_KyWlV73k"}'::jsonb,
     body := '{"op":"voca","slot":"pm"}'::jsonb) $$);
select 'OK' as result;
