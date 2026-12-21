-- 쪽지시험 리포트(QZ): 학부모 화면에서도 자녀 쪽지시험 리포트를 볼 수 있게
create or replace function public.fw_pull(p_token uuid, p_since timestamptz) returns jsonb
language plpgsql security definer set search_path=public as $$
declare s public.fw_sess; v_now timestamptz:=clock_timestamp(); v_rows jsonb; v_kids jsonb;
begin
  s:=fw_who(p_token);
  if s.role='parent' then
    v_kids:=fw_pkids(s.uid);
    select coalesce(jsonb_agg(jsonb_build_object('col',r.col,'id',r.id,'data',
      case
        when r.data is null then null
        when r.col='S' then jsonb_build_object('id',r.id,'name',r.data->'name','school',r.data->'school','grade',r.data->'grade',
                                               'tid',r.data->'tid','cid',r.data->'cid','grad',r.data->'grad',
                                               'vg',r.data->'vg','cr',r.data->'cr','days',r.data->'days')
        when r.col='T' then jsonb_build_object('id',r.id,'name',r.data->'name','role',r.data->'role')
        when r.col='FX' then r.data-'key'-'files'-'lsrc'
        else r.data end)),'[]'::jsonb)
    into v_rows
    from fw_rec r
    where (p_since is null and r.data is not null or r.updated_at>p_since)
      and ((r.col='S' and v_kids ? r.id)
        or (r.col in ('tasks','L','PM','QZ') and v_kids ? r.sid)
        or (r.col='R' and v_kids ? r.sid and (r.data is null or r.data ? 'voca'))
        or (r.col='C' and r.data is not null)
        or (r.col='FR' and v_kids ? r.sid)
        or (r.col='W' and v_kids ? r.id)
        or (r.col='meta' and r.id like 'WB\_%')
        or r.col='FX'
        or r.col='T');
    v_rows:=v_rows||jsonb_build_array(jsonb_build_object('col','PA','id',s.uid,'data',jsonb_build_object(
      'id',s.uid,'phone',substr(s.uid,3),'kids',v_kids,
      'name',(select string_agg(data->>'name','·' order by data->>'name') from fw_rec where col='S' and v_kids ? id and coalesce(data->>'grad','') in ('','false','0'))||' 학부모님')));
    return jsonb_build_object('now',v_now,'rows',v_rows);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('col',r.col,'id',r.id,'data',
    case
      when r.data is null then null
      when r.col='T' and not (s.role='owner' or r.id=s.uid) then r.data-'pw'
      when r.col='E' and s.role='student' then (r.data-'res')||jsonb_build_object('res',
           case when r.data->'res' ? s.uid then jsonb_build_object(s.uid,r.data->'res'->s.uid) else '{}'::jsonb end)
      when r.col='FX' and s.role='student' then r.data-'key'-'files'-'lsrc'
      else r.data end)),'[]'::jsonb)
  into v_rows
  from fw_rec r
  where (p_since is null and r.data is not null or r.updated_at>p_since)
    and (s.role<>'student' or (r.col not in ('N','L','PC','M','I','PM') and (r.col in ('T','C','E','meta','FX') or r.sid=s.uid)))
    and (r.col<>'RS' or r.sid=s.uid)
    and (r.col<>'M' or r.data is null or r.data->>'room'='all' or r.data->>'by'=s.uid or coalesce(r.data->'to','[]'::jsonb) ? s.uid);
  return jsonb_build_object('now',v_now,'rows',v_rows);
end $$;

select 'OK update21' as result;
