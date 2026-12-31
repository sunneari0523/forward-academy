-- 방학 플래너 랭킹: 특강 학생끼리 이름·학년·공부 시간만 볼 수 있게 (다른 기록은 안 보여요)
create or replace function public.fw_vp_rank(p_token uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare s public.fw_sess; d0 date:=(now() at time zone 'Asia/Seoul')::date; ws date; v_ms numeric:=extract(epoch from now())*1000; v_rows jsonb;
begin
  s:=fw_who(p_token);
  if s.role='parent' or (s.role='student' and not exists(select 1 from fw_rec where col='S' and id=s.uid and data->'vp'->>'on'='1')) then
    raise exception '특강 학생만 볼 수 있어요'; end if;
  ws:=d0-(extract(isodow from d0)::int-1);
  with st as (
    select id, data->>'name' n, coalesce(data->>'grade','') g from fw_rec
    where col='S' and data is not null and data->'vp'->>'on'='1' and coalesce(data->>'grad','') in ('','false','0')
      and (id=s.uid or not (id='s_test' or (coalesce(data->>'name','')||' '||coalesce(data->>'school','')) ~* '테스트|test'))
  ), sd as (
    select r.sid, r.data->>'date' dt, (r.data->>'end' is null and coalesce((r.data->>'pz')::numeric,0)=0) lv,
      case when r.data->>'end' is not null then coalesce((r.data->>'mins')::numeric,0)
        else least(case when r.data->>'lec'='1' then 180 else 720 end,
          greatest(0,(coalesce(nullif((r.data->>'pz')::numeric,0),v_ms)-(r.data->>'start')::numeric-coalesce((r.data->>'pms')::numeric,0))/60000)) end m
    from fw_rec r join st on st.id=r.sid
    where r.col='SD' and r.data is not null and not r.data ? 'vp' and coalesce(r.data->>'del','')<>'true'
      and r.data->>'date'>=to_char(ws-7,'YYYY-MM-DD') and r.data->>'date'<=to_char(d0,'YYYY-MM-DD')
  ), ag as (
    select sid, sum(m) filter(where dt=to_char(d0,'YYYY-MM-DD')) d, sum(m) filter(where dt>=to_char(ws,'YYYY-MM-DD')) w,
      sum(m) filter(where dt<to_char(ws,'YYYY-MM-DD')) l, bool_or(lv) lv from sd group by sid)
  select coalesce(jsonb_agg(jsonb_build_object('id',st.id,'n',st.n,'g',st.g,'d',round(coalesce(ag.d,0)),'w',round(coalesce(ag.w,0)),
    'l',round(coalesce(ag.l,0)),'live',case when ag.lv then 1 else 0 end)),'[]'::jsonb) into v_rows from st left join ag on ag.sid=st.id;
  return jsonb_build_object('rows',v_rows);
end $$;
revoke all on function public.fw_vp_rank(uuid) from public;
grant execute on function public.fw_vp_rank(uuid) to anon, authenticated;

-- 인강 제출 알림: 30분마다 9:00~23:30(한국 시간) (서버 함수 notify를 먼저 새 버전으로 올린 뒤 실행하세요)
select cron.unschedule('fw-lec') where exists (select 1 from cron.job where jobname='fw-lec');
select cron.schedule('fw-lec', '*/30 0-14 * * *',
$$ select net.http_post(
     url := 'https://ltvejlubynybtladghkm.supabase.co/functions/v1/notify',
     headers := '{"Content-Type":"application/json","apikey":"sb_publishable_3trcVQfRXg5HONzqdS2jkg_KyWlV73k"}'::jsonb,
     body := '{"op":"lec"}'::jsonb) $$);
select jobname,schedule,active from cron.job order by jobname;
