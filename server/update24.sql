-- 방학 플래너 기상 알람: 매일 아침 6:00~7:50(한국 시간) 10분마다 확인해서, 기상 체크 전인 특강 학생에게만 알림
-- (서버 함수 notify를 먼저 새 버전으로 올린 뒤 실행하세요)
select cron.unschedule('fw-wake') where exists (select 1 from cron.job where jobname='fw-wake');
select cron.schedule('fw-wake', '*/10 21,22 * * *',  -- 21:00~22:50 UTC = 06:00~07:50 KST
$$ select net.http_post(
     url := 'https://ltvejlubynybtladghkm.supabase.co/functions/v1/notify',
     headers := '{"Content-Type":"application/json","apikey":"sb_publishable_3trcVQfRXg5HONzqdS2jkg_KyWlV73k"}'::jsonb,
     body := '{"op":"wake"}'::jsonb) $$);
select jobname,schedule,active from cron.job order by jobname;
