-- 겨울방학 시간표 신청: 학생이 고르면 서버가 바로 원장이 만든 시간표 반(vk 표시된 반)에 넣어요
-- 안내 받은 학생(vk='cv_mock' 반의 to 명단)만 고를 수 있어요
-- 테스트는 요일마다 정원 5명 (동시에 눌러도 6명째는 못 들어가요)
-- (이미 실행했어도 다시 실행하면 새 내용으로 바뀌어요)
create or replace function public.fw_vac_pick(p_token uuid, p_cls jsonb, p_tday int, p_mock int) returns jsonb
language plpgsql security definer set search_path=public as $$
declare s public.fw_sess; v_t text; v_n int; r record; v_in boolean; v_ids jsonb; v_must boolean; v_k text;
begin
  s:=fw_who(p_token);
  if s.role<>'student' then raise exception '학생만 고를 수 있어요'; end if;
  if (now() at time zone 'Asia/Seoul')::date > date '2026-12-24' then raise exception '마감됐어요. 선생님께 쪽지로 말해 주세요'; end if;
  if p_tday not in (1,2,3) then raise exception '테스트 요일을 골라 주세요'; end if;
  perform 1 from fw_rec where col='C' and data ? 'vk' for update;
  if not exists(select 1 from fw_rec where col='C' and data->>'vk'='cv_mock' and coalesce(data->'to','[]'::jsonb) ? s.uid) then
    raise exception '안내 대상 학생이 아니에요'; end if;
  v_t:='cv_t'||p_tday;
  select jsonb_array_length(coalesce(data->'sids','[]'::jsonb)) - case when coalesce(data->'sids','[]'::jsonb) ? s.uid then 1 else 0 end
    into v_n from fw_rec where col='C' and data->>'vk'=v_t;
  if v_n is null then raise exception '테스트 반이 아직 정해지지 않았어요. 선생님께 말해 주세요'; end if;
  if v_n>=5 then raise exception 'full'; end if;
  select coalesce(data->>'grade','') ~ '고\s*[23]' into v_must from fw_rec where col='S' and id=s.uid;
  for r in select id,data from fw_rec where col='C' and data ? 'vk' and data is not null loop
    v_k:=r.data->>'vk';
    v_in := case
      when v_k in ('cv_form','cv_flow','cv_core') then coalesce(p_cls->>v_k,'')='1'
      when v_k in ('cv_t1','cv_t2','cv_t3') then v_k=v_t
      when v_k='cv_mock' then coalesce(v_must,false) or p_mock=1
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
