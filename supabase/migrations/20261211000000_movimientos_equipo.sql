-- Trazabilidad de equipos: préstamos, devoluciones, cambios de estado, ubicación y mantenimiento.
-- La tabla la llena un trigger sobre public.equipos; las apps solo pueden leerla (y solo los admins).

create table if not exists public.movimientos_equipo (
  id uuid primary key default gen_random_uuid(),
  equipo_id text not null,
  equipo_nombre text,
  tipo text not null,
  antes jsonb,
  despues jsonb,
  detalle text,
  realizado_por uuid,
  realizado_por_nombre text,
  fecha_evento timestamptz not null default now(),
  fecha_registro timestamptz not null default now(),
  origen text not null default 'sistema',
  historial_id text,
  constraint movimientos_tipo_valido check (tipo in ('prestamo', 'devolucion', 'estado', 'ubicacion', 'mantenimiento')),
  constraint movimientos_origen_valido check (origen in ('sistema', 'heredado'))
);

create index if not exists movimientos_equipo_idx on public.movimientos_equipo (equipo_id, fecha_evento desc);
create index if not exists movimientos_tipo_idx on public.movimientos_equipo (tipo, fecha_evento desc);
create unique index if not exists movimientos_historial_idx
  on public.movimientos_equipo (historial_id) where historial_id is not null;

-- Convierte texto a fecha sin lanzar error.
create or replace function public.fecha_texto_segura(p_valor text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  return nullif(btrim(coalesce(p_valor, '')), '')::timestamptz;
exception
  when others then
    return null;
end;
$$;

-- Usa la fecha que mandó la app (operaciones offline) solo si es de los últimos 30 días y no está en el futuro.
create or replace function public.acotar_fecha_evento(p_fecha timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case
    when p_fecha is not null and p_fecha <= now() and p_fecha >= now() - interval '30 days' then p_fecha
    else now()
  end;
$$;

create or replace function public.ubicacion_equipo(p_data jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'edificio', nullif(btrim(coalesce(p_data ->> 'edificio', '')), ''),
    'espacio', nullif(btrim(coalesce(p_data ->> 'espacio', '')), ''),
    'area', nullif(btrim(coalesce(p_data ->> 'area', '')), '')
  );
$$;

create or replace function public.poseedor_equipo(p_data jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'alumno_nombre', nullif(btrim(coalesce(p_data ->> 'alumno_nombre', '')), ''),
    'alumno_matricula', coalesce(
      nullif(btrim(coalesce(p_data ->> 'alumno_matricula', '')), ''),
      nullif(btrim(coalesce(p_data ->> 'matricula', '')), '')
    ),
    'poseedor_actual', nullif(btrim(coalesce(p_data ->> 'poseedor_actual', '')), ''),
    'personal_id', nullif(btrim(coalesce(p_data ->> 'personal_id', '')), '')
  ));
$$;

-- Agrega el nombre del personal administrativo, para que el movimiento se entienda aunque después se elimine.
create or replace function public.poseedor_con_nombre(p_poseedor jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nombre text;
begin
  if p_poseedor ->> 'personal_id' is null then
    return p_poseedor;
  end if;
  begin
    select nombre into v_nombre from public.personal_administrativo where id = (p_poseedor ->> 'personal_id')::uuid;
  exception when invalid_text_representation then
    v_nombre := null;
  end;
  return p_poseedor || jsonb_strip_nulls(jsonb_build_object('personal_nombre', v_nombre));
end;
$$;

-- ¿La ruta edificio › espacio › área existe en el catálogo? Si ya no existe, el cambio en el equipo
-- viene de renombrar el catálogo (el equipo no se movió) y no se registra como movimiento.
create or replace function public.ubicacion_en_catalogo(p_ubicacion jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_ubicacion ->> 'edificio' is null then true
    else exists (
      select 1
      from public.edificios e
      left join public.espacios s on s.edificio_id = e.id and s.nombre = p_ubicacion ->> 'espacio'
      left join public.areas a on a.espacio_id = s.id and a.nombre = p_ubicacion ->> 'area'
      where e.nombre = p_ubicacion ->> 'edificio'
        and (p_ubicacion ->> 'espacio' is null or s.id is not null)
        and (p_ubicacion ->> 'area' is null or a.id is not null)
    )
  end;
$$;

create or replace function public.agregar_movimiento_equipo(
  p_equipo_id text,
  p_equipo_nombre text,
  p_tipo text,
  p_antes jsonb,
  p_despues jsonb,
  p_detalle text,
  p_realizado_por uuid,
  p_realizado_por_nombre text,
  p_fecha_evento timestamptz
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.movimientos_equipo (
    equipo_id, equipo_nombre, tipo, antes, despues, detalle,
    realizado_por, realizado_por_nombre, fecha_evento
  )
  values (
    p_equipo_id, p_equipo_nombre, p_tipo, p_antes, p_despues, nullif(btrim(coalesce(p_detalle, '')), ''),
    p_realizado_por, p_realizado_por_nombre, coalesce(p_fecha_evento, now())
  );
$$;

create or replace function public.registrar_movimientos_equipo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  v_new jsonb := new.data;
  v_nombre_equipo text := new.data ->> 'nombre';
  v_uid uuid := (select auth.uid());
  v_usuario text;
  v_estado_antes text := v_old ->> 'estado';
  v_estado_ahora text := v_new ->> 'estado';
  v_en_poder_antes boolean := public.estado_en_poder(v_old ->> 'estado');
  v_en_poder_ahora boolean := public.estado_en_poder(v_new ->> 'estado');
  v_ubicacion_antes jsonb := public.ubicacion_equipo(v_old);
  v_ubicacion_ahora jsonb := public.ubicacion_equipo(v_new);
  v_poseedor_antes jsonb := public.poseedor_con_nombre(public.poseedor_equipo(v_old));
  v_poseedor_ahora jsonb := public.poseedor_con_nombre(public.poseedor_equipo(v_new));
  -- Solo cuenta si la responsiva se aceptó en este mismo cambio (no la de un préstamo anterior).
  v_responsiva timestamptz := case
    when v_old -> 'responsiva_aceptada_en' is distinct from v_new -> 'responsiva_aceptada_en'
      then public.fecha_texto_segura(v_new ->> 'responsiva_aceptada_en')
  end;
begin
  select nombre into v_usuario from public.profiles where id = v_uid;
  v_usuario := coalesce(v_usuario, 'Sistema');

  -- Préstamo, devolución y estado
  if v_estado_antes is distinct from v_estado_ahora then
    if v_en_poder_ahora and not v_en_poder_antes then
      perform public.agregar_movimiento_equipo(
        new.id, v_nombre_equipo, 'prestamo',
        jsonb_build_object('estado', v_estado_antes),
        v_poseedor_ahora || jsonb_build_object('estado', v_estado_ahora)
          || case when v_responsiva is not null
               then jsonb_build_object('responsiva_aceptada_en', v_responsiva)
               else '{}'::jsonb end,
        null, v_uid, v_usuario,
        public.acotar_fecha_evento(public.fecha_prestamo_equipo(v_new))
      );
    elsif v_en_poder_antes and upper(coalesce(v_estado_ahora, '')) = 'DISPONIBLE' then
      perform public.agregar_movimiento_equipo(
        new.id, v_nombre_equipo, 'devolucion',
        v_poseedor_antes || jsonb_build_object('estado', v_estado_antes),
        jsonb_strip_nulls(jsonb_build_object(
          'estado', v_estado_ahora,
          'condicion_fisica', nullif(btrim(coalesce(v_new ->> 'condicion_fisica', '')), '')
        )),
        null, v_uid, v_usuario, now()
      );
    elsif tg_op = 'UPDATE' then
      perform public.agregar_movimiento_equipo(
        new.id, v_nombre_equipo, 'estado',
        jsonb_build_object('estado', v_estado_antes),
        jsonb_build_object('estado', v_estado_ahora),
        null, v_uid, v_usuario, now()
      );
    end if;
  elsif tg_op = 'UPDATE' and v_en_poder_ahora and v_poseedor_antes is distinct from v_poseedor_ahora then
    perform public.agregar_movimiento_equipo(
      new.id, v_nombre_equipo, 'prestamo',
      v_poseedor_antes || jsonb_build_object('estado', v_estado_antes),
      v_poseedor_ahora || jsonb_build_object('estado', v_estado_ahora),
      'Cambio de quien tiene el equipo', v_uid, v_usuario, now()
    );
  end if;

  -- Ubicación
  if v_ubicacion_antes is distinct from v_ubicacion_ahora then
    if tg_op = 'INSERT' then
      perform public.agregar_movimiento_equipo(
        new.id, v_nombre_equipo, 'ubicacion', null, v_ubicacion_ahora,
        'Ubicación inicial', v_uid, v_usuario, now()
      );
    elsif public.ubicacion_en_catalogo(v_ubicacion_antes) then
      perform public.agregar_movimiento_equipo(
        new.id, v_nombre_equipo, 'ubicacion', v_ubicacion_antes, v_ubicacion_ahora,
        null, v_uid, v_usuario, now()
      );
    end if;
  end if;

  -- Mantenimiento
  if tg_op = 'UPDATE'
    and nullif(btrim(coalesce(v_new ->> 'fecha_revision', '')), '') is not null
    and v_old -> 'fecha_revision' is distinct from v_new -> 'fecha_revision'
  then
    perform public.agregar_movimiento_equipo(
      new.id, v_nombre_equipo, 'mantenimiento',
      jsonb_strip_nulls(jsonb_build_object(
        'condicion_fisica', v_old ->> 'condicion_fisica',
        'fecha_revision', v_old ->> 'fecha_revision'
      )),
      jsonb_strip_nulls(jsonb_build_object(
        'condicion_fisica', v_new ->> 'condicion_fisica',
        'fecha_revision', v_new ->> 'fecha_revision',
        'tipo_mantenimiento', v_new ->> 'tipo_mantenimiento',
        'observacion_revision', v_new ->> 'observacion_revision'
      )),
      v_new ->> 'observacion_revision', v_uid, v_usuario,
      public.acotar_fecha_evento(public.fecha_texto_segura(v_new ->> 'fecha_revision'))
    );
  end if;

  return new;
end;
$$;

revoke all on function public.fecha_texto_segura(text) from public, anon, authenticated;
revoke all on function public.acotar_fecha_evento(timestamptz) from public, anon, authenticated;
revoke all on function public.ubicacion_equipo(jsonb) from public, anon, authenticated;
revoke all on function public.poseedor_equipo(jsonb) from public, anon, authenticated;
revoke all on function public.poseedor_con_nombre(jsonb) from public, anon, authenticated;
revoke all on function public.ubicacion_en_catalogo(jsonb) from public, anon, authenticated;
revoke all on function public.agregar_movimiento_equipo(text, text, text, jsonb, jsonb, text, uuid, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.registrar_movimientos_equipo() from public, anon, authenticated;

drop trigger if exists equipos_z_registrar_movimientos on public.equipos;
create trigger equipos_z_registrar_movimientos
  after insert or update on public.equipos
  for each row execute function public.registrar_movimientos_equipo();

-- Los usuarios normales (app móvil) pueden enviar la aceptación de la responsiva al prestar.
create or replace function public.update_equipo(p_id text, p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_role text;
  current_state text;
  requested_state text;
  allowed_user_fields constant text[] := array[
    'estado',
    'usuarioActual',
    'alumno_nombre',
    'alumno_matricula',
    'poseedor_actual',
    'fecha_prestamo',
    'condicion_fisica',
    'personal_id',
    'responsiva_aceptada_en'
  ];
  changed_fields text[];
begin
  select rol
  into caller_role
  from public.profiles
  where id = (select auth.uid())
    and not must_change_password;

  if caller_role is null then
    raise exception 'Se requiere una cuenta SIGAT activa.';
  end if;

  if caller_role not in ('admin', 'superadmin') then
    select upper(coalesce(data ->> 'estado', ''))
    into current_state
    from public.equipos
    where id = p_id
    for update;

    if not found then
      raise exception 'Equipo no encontrado: %', p_id;
    end if;

    select array_agg(key)
    into changed_fields
    from jsonb_object_keys(p_changes) as fields(key);

    if changed_fields is null
      or exists (
        select 1
        from unnest(changed_fields) as changed(key)
        where not changed.key = any(allowed_user_fields)
      )
    then
      raise exception 'No tienes permiso para editar esos datos del equipo.';
    end if;

    if p_changes ? 'estado' then
      requested_state := upper(p_changes ->> 'estado');

      if requested_state = 'PRESTADO' and current_state <> 'DISPONIBLE' then
        raise exception 'Solo se pueden prestar equipos disponibles.';
      end if;

      if requested_state = 'DISPONIBLE'
        and current_state not in ('PRESTADO', 'NO RESPONDE', 'SIN ENTREGAR')
      then
        raise exception 'El equipo no está registrado como prestado.';
      end if;

      if requested_state not in ('PRESTADO', 'DISPONIBLE') then
        raise exception 'Ese cambio de estado requiere permisos de administrador.';
      end if;
    end if;
  end if;

  update public.equipos
  set data = data || p_changes
  where id = p_id;

  if not found then
    raise exception 'Equipo no encontrado: %', p_id;
  end if;
end;
$$;


-- Acceso: solo lectura y solo para administradores. Nadie escribe directamente.
alter table public.movimientos_equipo enable row level security;

drop policy if exists "Admins can read equipment movements" on public.movimientos_equipo;
create policy "Admins can read equipment movements"
  on public.movimientos_equipo for select to authenticated
  using ((select public.is_sigat_admin()));

revoke all on public.movimientos_equipo from anon, authenticated;
grant select on public.movimientos_equipo to authenticated;

-- Copia única de los movimientos que ya existían en historial (marcados como 'heredado':
-- los escribían las apps, así que pueden estar incompletos). Re-ejecutable.
insert into public.movimientos_equipo (
  equipo_id, equipo_nombre, tipo, despues, detalle,
  realizado_por, realizado_por_nombre, fecha_evento, fecha_registro, origen, historial_id
)
select
  btrim(h.data ->> 'idEquipo'),
  h.data ->> 'nombreEquipo',
  case upper(btrim(h.data ->> 'accion'))
    when 'PRÉSTAMO' then 'prestamo'
    when 'DEVOLUCIÓN' then 'devolucion'
    when 'MANTENIMIENTO' then 'mantenimiento'
    else 'estado'
  end,
  jsonb_build_object('accion', h.data ->> 'accion'),
  h.data ->> 'observaciones',
  case
    when h.data ->> 'registrado_por' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (h.data ->> 'registrado_por')::uuid
  end,
  coalesce(nullif(btrim(coalesce(h.data ->> 'admin', '')), ''), 'Desconocido'),
  coalesce(h.fecha, public.fecha_prestamo_equipo(jsonb_build_object('fecha_prestamo', h.data -> 'fecha'))),
  coalesce(h.fecha, now()),
  'heredado',
  h.id
from public.historial h
where nullif(btrim(coalesce(h.data ->> 'idEquipo', '')), '') is not null
  and coalesce(h.fecha, public.fecha_prestamo_equipo(jsonb_build_object('fecha_prestamo', h.data -> 'fecha'))) is not null
  and (
    upper(btrim(h.data ->> 'accion')) in (
      'PRÉSTAMO', 'DEVOLUCIÓN', 'MANTENIMIENTO', 'BAJA', 'REACTIVACIÓN', 'FALTA RETIRADA', 'MARCA DE FALTA'
    )
    or upper(btrim(h.data ->> 'accion')) like 'FALTA AUTOMÁTICA%'
  )
on conflict (historial_id) where historial_id is not null do nothing;
