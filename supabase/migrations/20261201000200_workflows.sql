create function public.restaurant_workflow(p_outlet uuid,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  outlet public.outlets;
  item public.menu;
  ord public.orders;
  doc public.documents;
  original public.documents;
  profile public.billing_profiles;
  assignment public.staff;
  oid uuid := (p_data->>'orderId')::uuid;
  subject uuid := (p_data->>'id')::uuid;
  items jsonb;
  lines jsonb;
  result jsonb;
  subtotal bigint;
  tax bigint := 0;
  total bigint;
  kind text;
  tender text;
  reason text;
  new_status text;
  docno text;
  now_at timestamptz;
  india_date date;
  operational text[] := array['owner','manager','cashier'];
begin
  if auth.uid() is null then raise sqlstate 'PT401' using message = 'Sign in required'; end if;
  select * into outlet from public.outlets where id=p_outlet;

  case p_action
  when 'workspace' then
    perform engine.require_role(p_outlet,array['owner','manager','cashier','kitchen']);
    select jsonb_build_object('outlet',to_jsonb(outlet),'restaurant',r.name,
      'owner',engine.has_role(p_outlet,array['owner']),
      'counter',engine.has_role(p_outlet,operational),
      'kitchen',outlet.kitchen_enabled and engine.has_role(p_outlet,array['owner','manager','kitchen']),
      'corrections',engine.has_role(p_outlet,array['owner','manager']),
      'live',coalesce((select live_enabled from public.billing_profiles where outlet_id=p_outlet),false))
    into result from public.restaurants r where r.id=outlet.restaurant_id;
    return result;
  when 'outlet.create' then
    perform engine.require_role(p_outlet,array['owner']);
    insert into public.outlets(restaurant_id,name) values(outlet.restaurant_id,trim(p_data->>'name')) returning id into subject;
    perform engine.audit(p_outlet,p_action,subject);
    return jsonb_build_object('id',subject);
  when 'outlet.kitchen' then
    perform engine.require_role(p_outlet,array['owner']);
    if jsonb_typeof(p_data->'enabled') is distinct from 'boolean' then
      raise sqlstate 'PT400' using message='Choose whether to enable the kitchen queue';
    end if;
    perform 1 from public.outlets where id=p_outlet for update;
    if p_data->'enabled'='false'::jsonb and exists (
      select from public.orders where outlet_id=p_outlet and status in ('new','preparing')
    ) then raise sqlstate 'PT409' using message='Finish active kitchen tickets before disabling the queue'; end if;
    update public.outlets set kitchen_enabled=(p_data->>'enabled')::boolean where id=p_outlet;
    perform engine.audit(p_outlet,p_action,p_outlet,jsonb_build_object('enabled',p_data->'enabled'));
    return '{}'::jsonb;
  when 'staff.list' then
    perform engine.require_role(p_outlet,array['owner']);
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'email',u.email,'role',s.role) order by u.email,s.role),'[]')
      into result from public.staff s join auth.users u on u.id=s.user_id where s.outlet_id=p_outlet;
    return result;
  when 'staff.grant' then
    perform engine.require_role(p_outlet,array['owner']);
    if coalesce(p_data->>'role','') not in ('manager','cashier','kitchen') then
      raise sqlstate 'PT400' using message='Choose a staff role';
    end if;
    select id into subject from auth.users where lower(email)=lower(trim(p_data->>'email')) and email_confirmed_at is not null;
    if subject is null then raise sqlstate 'PT404' using message='Create and confirm the staff user in Supabase Auth first'; end if;
    insert into public.staff(restaurant_id,outlet_id,user_id,role)
      values(outlet.restaurant_id,p_outlet,subject,p_data->>'role') on conflict do nothing;
    if found then perform engine.audit(p_outlet,p_action,subject,jsonb_build_object('role',p_data->>'role')); end if;
    return jsonb_build_object('userId',subject);
  when 'staff.revoke' then
    perform engine.require_role(p_outlet,array['owner']);
    delete from public.staff where id=subject and outlet_id=p_outlet returning * into assignment;
    if found then perform engine.audit(p_outlet,p_action,assignment.user_id,jsonb_build_object('role',assignment.role)); end if;
    return '{}'::jsonb;
  when 'menu.list' then
    perform engine.require_role(p_outlet,operational);
    select coalesce(jsonb_agg(to_jsonb(m) order by m.name),'[]') into result from public.menu m where outlet_id=p_outlet;
    return result;
  when 'menu.save' then
    if subject is null then
      perform engine.require_role(p_outlet,array['owner']);
      insert into public.menu(outlet_id,name,price_paise,available)
        values(p_outlet,trim(p_data->>'name'),(p_data->>'pricePaise')::integer,(p_data->>'available')::boolean)
        returning * into item;
    else
      perform engine.require_role(p_outlet,array['owner']);
      update public.menu set name=trim(p_data->>'name'),price_paise=(p_data->>'pricePaise')::integer,
        available=(p_data->>'available')::boolean where id=subject and outlet_id=p_outlet returning * into item;
      if not found then raise sqlstate 'PT404' using message='Menu item not found'; end if;
    end if;
    perform engine.audit(p_outlet,p_action,item.id,to_jsonb(item));
    return to_jsonb(item);
  when 'orders.list' then
    perform engine.require_role(p_outlet,operational);
    select coalesce(jsonb_agg(to_jsonb(o) - 'items' - 'key' order by o.created_at desc),'[]') into result
      from (select * from public.orders where outlet_id=p_outlet order by created_at desc limit 100) o;
    return result;
  when 'kitchen.list' then
    perform engine.require_role(p_outlet,array['owner','manager','kitchen']);
    if not outlet.kitchen_enabled then raise sqlstate 'PT404' using message='Kitchen queue is disabled'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'status',o.status,'created_at',o.created_at,
      'lines',(select jsonb_agg(jsonb_build_object('name',line->'name','quantity',line->'quantity')) from jsonb_array_elements(o.lines) line))
      order by o.created_at),'[]') into result
      from public.orders o where o.outlet_id=p_outlet and o.status in ('new','preparing','ready');
    return result;
  when 'orders.create' then
    perform engine.require_role(p_outlet,operational);
    items := p_data->'items';
    if jsonb_typeof(items) is distinct from 'array' then raise sqlstate 'PT400' using message='Choose menu items'; end if;
    if jsonb_array_length(items) not between 1 and 100 or (p_data->>'key') is null then
      raise sqlstate 'PT400' using message='An order requires a key and 1 to 100 items';
    end if;
    select jsonb_agg(jsonb_build_object('id',i.id,'quantity',i.quantity) order by i.id)
      into result from jsonb_to_recordset(items) i(id uuid,quantity integer);
    items := result;
    if exists (select from jsonb_to_recordset(items) i(id uuid,quantity integer)
       group by i.id having i.id is null or count(*) > 1 or count(quantity)=0 or min(quantity)<1 or max(quantity)>100) then
      raise sqlstate 'PT400' using message='Invalid item or quantity';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_outlet::text || ':' || ((p_data->>'key')::uuid)::text,0));
    select * into ord from public.orders where outlet_id=p_outlet and key=(p_data->>'key')::uuid;
    if found then
      if ord.items <> items then raise sqlstate 'PT409' using message='Order key already used for different items'; end if;
      return jsonb_build_object('id',ord.id);
    end if;
    select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'quantity',i.quantity,'unitPricePaise',m.price_paise) order by m.id),
      sum(m.price_paise::bigint*i.quantity) into lines,subtotal
      from jsonb_to_recordset(items) i(id uuid,quantity integer)
      join public.menu m on m.id=i.id and m.outlet_id=p_outlet and m.available;
    if lines is null or jsonb_array_length(lines) <> jsonb_array_length(items) then
      raise sqlstate 'PT409' using message='An item is unavailable';
    end if;
    select * into outlet from public.outlets where id=p_outlet for share;
    insert into public.orders(outlet_id,key,items,lines,subtotal_paise,status)
      values(p_outlet,(p_data->>'key')::uuid,items,lines,subtotal,case when outlet.kitchen_enabled then 'new' else 'ready' end)
      returning * into ord;
    perform engine.audit(p_outlet,p_action,ord.id);
    return jsonb_build_object('id',ord.id);
  when 'kitchen.advance' then
    perform engine.require_role(p_outlet,array['owner','manager','kitchen']);
    if not outlet.kitchen_enabled then raise sqlstate 'PT404' using message='Kitchen queue is disabled'; end if;
    new_status := p_data->>'status';
    if coalesce(new_status,'') not in ('preparing','ready') then raise sqlstate 'PT400' using message='Invalid preparation status'; end if;
    update public.orders set status=new_status where id=oid and outlet_id=p_outlet
      and status=case new_status when 'preparing' then 'new' else 'preparing' end;
    if found then
      perform engine.audit(p_outlet,p_action,oid,jsonb_build_object('status',new_status));
    elsif not exists (select from public.orders where id=oid and outlet_id=p_outlet and status=new_status) then
      raise sqlstate 'PT409' using message='Order cannot advance to this status';
    end if;
    return '{}'::jsonb;
  when 'checkout' then
    perform engine.require_role(p_outlet,operational);
    tender := p_data->>'tender';
    if coalesce(tender,'') not in ('cash','card','upi') then raise sqlstate 'PT400' using message='Choose a tender'; end if;
    select * into ord from public.orders where id=oid and outlet_id=p_outlet for update;
    if not found then raise sqlstate 'PT404' using message='Order not found'; end if;
    select * into doc from public.documents where order_id=oid and original_id is null;
    if found then
      if (select t.kind from public.tenders t where t.order_id=oid) <> tender then
        raise sqlstate 'PT409' using message='Order already checked out with a different tender';
      end if;
      return to_jsonb(doc);
    end if;
    if ord.status <> 'ready' then raise sqlstate 'PT409' using message='Order must be ready'; end if;
    select * into profile from public.billing_profiles where outlet_id=p_outlet for share;
    now_at := clock_timestamp();
    india_date := (now_at at time zone 'Asia/Kolkata')::date;
    subtotal := ord.subtotal_paise;
    total := subtotal;
    kind := 'demo_receipt';
    docno := 'DEMO-' || oid::text;
    result := jsonb_build_object('merchant',jsonb_build_object('name',(select name from public.restaurants where id=outlet.restaurant_id)));
    if profile.live_enabled then
      if p_data->'directConsumer' is distinct from 'true'::jsonb then
        raise sqlstate 'PT400' using message='Confirm direct in-state sale to an unregistered consumer';
      end if;
      tax := round(subtotal::numeric * profile.tax_bps / 20000)::bigint;
      total := subtotal + tax * 2;
      if total >= 5000000 then raise sqlstate 'PT400' using message='Sale exceeds this billing profile limit'; end if;
      kind := 'tax_invoice';
      docno := engine.next_number(profile.gstin,profile.invoice_series,india_date);
      result := jsonb_build_object('merchant',jsonb_build_object('name',profile.merchant_name,'address',profile.address,
        'gstin',profile.gstin,'stateCode',profile.state_code),'sac',profile.sac,'taxBps',profile.tax_bps,
        'taxablePaise',subtotal,'cgstPaise',tax,'sgstPaise',tax,'creditSeries',profile.credit_series,
        'reviewReference',profile.review_reference);
    end if;
    insert into public.tenders(order_id,kind,amount_paise) values(oid,tender,total);
    insert into public.documents(order_id,kind,number,snapshot,issued_at)
      values(oid,kind,docno,result || jsonb_build_object('currency','INR','lines',ord.lines,'subtotalPaise',subtotal,
        'totalPaise',total,'tender',tender,'outlet',outlet.name,'issueDate',india_date),now_at) returning * into doc;
    update public.orders set status='completed' where id=oid;
    perform engine.audit(p_outlet,p_action,doc.id);
    return to_jsonb(doc);
  when 'document.read', 'document.reprint' then
    perform engine.require_role(p_outlet,operational);
    select d.* into doc from public.documents d join public.orders o on o.id=d.order_id
      where o.outlet_id=p_outlet and (d.id=subject or (d.order_id=oid and d.original_id is null));
    if not found then raise sqlstate 'PT404' using message='Document not found'; end if;
    if p_action='document.reprint' then perform engine.audit(p_outlet,p_action,doc.id); end if;
    return to_jsonb(doc);
  when 'document.correct' then
    perform engine.require_role(p_outlet,array['owner','manager']);
    reason := trim(p_data->>'reason');
    if coalesce(length(reason),0) not between 1 and 500 then raise sqlstate 'PT400' using message='Enter a correction reason'; end if;
    select d.* into original from public.documents d join public.orders o on o.id=d.order_id
      where o.outlet_id=p_outlet and d.order_id=oid and d.original_id is null for update of d;
    if not found then raise sqlstate 'PT404' using message='Document not found'; end if;
    select * into doc from public.documents where original_id=original.id;
    if found then
      if doc.snapshot->>'reason' <> reason then raise sqlstate 'PT409' using message='Document already has a full correction'; end if;
      return to_jsonb(doc);
    end if;
    now_at := clock_timestamp();
    india_date := (now_at at time zone 'Asia/Kolkata')::date;
    kind := 'demo_correction';
    docno := 'DEMO-C-' || oid::text;
    if original.kind='tax_invoice' then
      select * into profile from public.billing_profiles where outlet_id=p_outlet for share;
      if not coalesce(profile.live_enabled,false) or profile.gstin <> original.snapshot#>>'{merchant,gstin}' then
        raise sqlstate 'PT409' using message='A matching approved live billing profile is required';
      end if;
      kind := 'credit_note';
      docno := engine.next_number(original.snapshot#>>'{merchant,gstin}',original.snapshot->>'creditSeries',india_date);
    end if;
    insert into public.documents(order_id,kind,number,original_id,snapshot,issued_at)
      values(oid,kind,docno,original.id,(original.snapshot - 'tender') || jsonb_build_object(
        'issueDate',india_date,'originalNumber',original.number,'originalIssueDate',original.snapshot->'issueDate','reason',reason),
        now_at) returning * into doc;
    perform engine.audit(p_outlet,p_action,doc.id,jsonb_build_object('original',original.id,'reason',reason));
    return to_jsonb(doc);
  else
    raise sqlstate 'PT404' using message='Action not found';
  end case;
end;
$$;
revoke execute on function public.restaurant_workflow(uuid,text,jsonb) from public, anon;
grant execute on function public.restaurant_workflow(uuid,text,jsonb) to authenticated;
