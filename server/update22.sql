-- 겨울방학 시간표 신청: 학생이 고르면 서버가 바로 시간표(cv_ 반)에 넣어요
-- 안내 받은 학생(cv_mock.to)만 고를 수 있어요
-- 테스트는 요일마다 정원 5명 (동시에 눌러도 6명째는 못 들어가요)
create or replace function public.fw_vac_pick(p_token uuid, p_cls jsonb, p_tday int, p_mock int) returns jsonb
language plpgsql security definer set search_path=public as $$
declare s public.fw_sess; v_t text; v_n int; r record; v_in boolean; v_ids jsonb; v_must boolean;
begin
  s:=fw_who(p_token);
  if s.role<>'student' then raise exception '학생만 고를 수 있어요'; end if;
  if (now() at time zone 'Asia/Seoul')::date > date '2026-12-24' then raise exception '마감됐어요. 선생님께 쪽지로 말해 주세요'; end if;
  if p_tday not in (1,2,3) then raise exception '테스트 요일을 골라 주세요'; end if;
  perform 1 from fw_rec where col='C' and id like 'cv\_%' for update;
  v_t:='cv_t'||p_tday;
  select jsonb_array_length(coalesce(data->'sids','[]'::jsonb)) - case when coalesce(data->'sids','[]'::jsonb) ? s.uid then 1 else 0 end
    into v_n from fw_rec where col='C' and id=v_t and data is not null;
  if v_n is null then raise exception '아직 안내가 시작되지 않았어요'; end if;
  if not exists(select 1 from fw_rec where col='C' and id='cv_mock' and coalesce(data->'to','[]'::jsonb) ? s.uid) then raise exception '안내 대상 학생이 아니에요'; end if;
  if v_n>=5 then raise exception 'full'; end if;
  select coalesce(data->>'grade','') ~ '고\s*[23]' into v_must from fw_rec where col='S' and id=s.uid;
  for r in select id,data from fw_rec where col='C' and id like 'cv\_%' and data is not null loop
    v_in := case
      when r.id in ('cv_form','cv_flow','cv_core') then coalesce(p_cls->>r.id,'')='1'
      when r.id in ('cv_t1','cv_t2','cv_t3') then r.id=v_t
      when r.id='cv_mock' then coalesce(v_must,false) or p_mock=1
      else null end;
    continue when v_in is null;
    select coalesce(jsonb_agg(x),'[]'::jsonb) into v_ids from jsonb_array_elements_text(coalesce(r.data->'sids','[]'::jsonb)) x where x<>s.uid;
    if v_in then v_ids:=v_ids||to_jsonb(s.uid); end if;
    update fw_rec set data=jsonb_set(r.data,'{sids}',v_ids), updated_at=clock_timestamp() where col='C' and id=r.id;
  end loop;
  return jsonb_build_object('ok',true);
end $$;
grant execute on function public.fw_vac_pick(uuid, jsonb, int, int) to anon, authenticated;

select 'OK update22' as result;
