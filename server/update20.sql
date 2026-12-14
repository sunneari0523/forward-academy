-- 학부모 화면에서 단어 목표·누적 오답·직접 등록한 단어장을 볼 수 있게 + 누적 복습 숙제 서버 자동 생성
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
        or (r.col in ('tasks','L','PM') and v_kids ? r.sid)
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

-- 누적 복습 숙제: 매일 0시 10분(한국 시간)에 서버가 자동으로 만들어요 (학생이 앱을 안 열어도)
create or replace function public.fw_cr_daily() returns int
language plpgsql security definer set search_path=public as $$
declare d0 text:=to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD'); dd text; s record; b text; tvf int; tvt int; f int; n int:=0;
        bname text; unit text; tid text; ttl text; rng text; kid text;
begin
  dd:=replace(d0,'-','');
  for s in select id,data from fw_rec where col='S' and data is not null and data->'cr'->>'on'='true'
             and coalesce(data->>'grad','') in ('','false','0') loop
    for b in select jsonb_array_elements_text(coalesce(s.data->'cr'->'b','[]'::jsonb)) loop
      kid:='CR'||s.id||'_'||dd||'_'||b;
      continue when exists(select 1 from fw_rec where col='tasks' and id=kid);
      tvf:=null; tvt:=null;
      select (data->>'vf')::int,(data->>'vt')::int into tvf,tvt from fw_rec
       where col='tasks' and data is not null and sid=s.id and data->>'kind'='voca' and data->>'vb'=b
         and coalesce(data->>'rd','')='' and coalesce(data->>'cr','')='' and coalesce(data->>'from',data->>'date')<=d0
         and data->>'vt' is not null
       order by (data->>'vt')::int desc,(data->>'vf')::int desc limit 1;
      continue when tvt is null;
      f:=least(coalesce((s.data->'cr'->'f'->>b)::int,1),tvf);
      bname:=case b when 'gd' then '고단끝' when 'gdx' then '고단끝 (파생어 포함)' when 'b1' then '100발100중 VOCA ①'
                    when 'b2' then '100발100중 VOCA ②' when 'b3' then '100발100중 VOCA ③'
                    else coalesce((select data->>'name' from fw_rec where col='meta' and id=b),'단어장') end;
      unit:=case when b in ('b1','b2','b3') then 'Day' when b like 'WB\_%' then coalesce((select data->>'unit' from fw_rec where col='meta' and id=b),'과') else '과' end;
      rng:=case when unit='Day' then 'Day '||f||case when f<>tvt then '~'||tvt else '' end
                else f||case when f<>tvt then '~'||tvt else '' end||unit end;
      ttl:='🔁 누적 복습 · '||bname||' '||rng;
      tid:=coalesce(s.data->>'tid',(select data->>'tid' from fw_rec where col='C' and id=s.data->>'cid'),'');
      insert into fw_rec(col,id,data,sid,updated_at) values('tasks',kid,
        jsonb_build_object('id',kid,'sid',s.id,'date',d0,'title',ttl,'kind','voca','status','todo','photos','[]'::jsonb,
          'note','','subAt','','by',tid,'made',d0,'vb',b,'vf',f,'vt',tvt,'cr',1),s.id,clock_timestamp())
      on conflict(col,id) do nothing;
      n:=n+1;
    end loop;
  end loop;
  return n;
end $$;
select cron.unschedule('fw-cr-daily') where exists (select 1 from cron.job where jobname='fw-cr-daily');
select cron.schedule('fw-cr-daily','10 15 * * *',$$ select public.fw_cr_daily() $$);  -- 15:10 UTC = 00:10 KST
select public.fw_cr_daily() as made_today;
