import { AlertTriangle, BadgeCheck, Ban, CheckCircle2, Edit3, KeyRound, Plus, RefreshCw, Search, ShieldCheck, Stethoscope, UserRoundX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react'
import { DictationButton } from '../../components/assistive/DictationButton'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import {
  AdminDoctorError,
  adminDoctorAdapter,
  type AdminDoctor,
  type AdminDoctorAdapter,
  type AdminDoctorDirectory,
  type AdminDoctorSpecialty,
} from '../../services/supabase/adminDoctorAdapter'

type ActiveFilter = 'all' | 'active' | 'inactive'
type AccessFilter = 'all' | 'pending' | 'ready'

const messageForError = (error: unknown) => {
  const code = error instanceof AdminDoctorError ? error.code : 'INTERNAL_ERROR'
  const messages = {
    UNAUTHORIZED: 'Tu sesión venció. Vuelve a iniciar sesión para continuar.',
    FORBIDDEN: 'Tu cuenta no tiene permiso para gestionar profesionales.',
    INVALID_INPUT: 'Revisa los datos ingresados y selecciona al menos una especialidad activa.',
    DOCTOR_NOT_FOUND: 'El profesional ya no está disponible. Actualiza el directorio.',
    INVALID_SPECIALTY: 'Una especialidad seleccionada ya no está activa. Actualiza el directorio.',
    SPECIALTY_IN_USE: 'No se puede retirar una especialidad vinculada al historial de citas.',
    EMAIL_ALREADY_EXISTS: 'Ya existe una cuenta con ese correo. Usa otro correo o verifica el directorio.',
    PROVISIONING_FAILED: 'No se pudo completar el acceso inicial. No reintentes hasta verificar el directorio.',
    NETWORK_ERROR: 'No pudimos comunicarnos con el servicio. Comprueba tu conexión e inténtalo nuevamente.',
    INTERNAL_ERROR: 'La respuesta recibida no fue válida. Actualiza el directorio antes de continuar.',
  } satisfies Record<AdminDoctorError['code'], string>
  return messages[code]
}

const doctorName = (doctor: AdminDoctor) => `${doctor.firstName} ${doctor.lastName}`

function PageHeading() {
  return <header className="role-page-heading">
    <div>
      <span className="eyebrow">ADM-02 · directorio verificado</span>
      <h1>Gestión de profesionales</h1>
      <p>Administra identidad operativa, especialidades y acceso inicial sin exponer credenciales ni información clínica.</p>
    </div>
    <div className="role-heading-scene" aria-hidden="true"><Stethoscope /><span /><i /></div>
  </header>
}

function StateBadge({ doctor }: { doctor: AdminDoctor }) {
  return <span className={`admin-doctor-state ${doctor.active ? 'is-active' : 'is-inactive'}`}>
    {doctor.active ? <CheckCircle2 aria-hidden="true" /> : <Ban aria-hidden="true" />}
    {doctor.active ? 'Activo' : 'Inactivo'}
  </span>
}

function AccessBadge({ doctor }: { doctor: AdminDoctor }) {
  return <span className={`admin-access-state ${doctor.mustChangePassword ? 'is-pending' : 'is-ready'}`}>
    {doctor.mustChangePassword ? <KeyRound aria-hidden="true" /> : <BadgeCheck aria-hidden="true" />}
    {doctor.mustChangePassword ? 'Acceso inicial pendiente' : 'Cuenta activada'}
  </span>
}

function SpecialtyChecklist({ specialties, selected = [] }: { specialties: AdminDoctorSpecialty[]; selected?: string[] }) {
  const active = specialties.filter((specialty) => specialty.active)
  return <fieldset className="checkbox-fieldset admin-specialty-fieldset">
    <legend>Especialidades activas</legend>
    {active.length ? active.map((specialty) => <label key={specialty.id}>
      <input type="checkbox" name="specialties" value={specialty.id} defaultChecked={selected.includes(specialty.id)} />
      <span>{specialty.name}</span>
    </label>) : <p>No hay especialidades activas disponibles.</p>}
  </fieldset>
}

function DoctorFields({ doctor, firstInputRef }: { doctor?: AdminDoctor; firstInputRef: RefObject<HTMLInputElement | null> }) {
  return <div className="field-row">
    <div className="field">
      <label htmlFor="admin-doctor-first-name">Nombres</label>
      <div className="input-shell">
        <input ref={firstInputRef} id="admin-doctor-first-name" name="firstName" defaultValue={doctor?.firstName ?? ''} required maxLength={100} autoComplete="off" />
        <DictationButton label="nombres del profesional" targetId="admin-doctor-first-name" />
      </div>
    </div>
    <div className="field">
      <label htmlFor="admin-doctor-last-name">Apellidos</label>
      <div className="input-shell">
        <input id="admin-doctor-last-name" name="lastName" defaultValue={doctor?.lastName ?? ''} required maxLength={100} autoComplete="off" />
        <DictationButton label="apellidos del profesional" targetId="admin-doctor-last-name" />
      </div>
    </div>
  </div>
}

export function AdminDoctorsPage({ adapter = adminDoctorAdapter }: { adapter?: AdminDoctorAdapter }) {
  const [directory, setDirectory] = useState<AdminDoctorDirectory | null>(null)
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('all')
  const [accessFilter, setAccessFilter] = useState<AccessFilter>('all')
  const [specialtyFilter, setSpecialtyFilter] = useState('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<AdminDoctor | null>(null)
  const [toggleTarget, setToggleTarget] = useState<AdminDoctor | null>(null)
  const [mutationError, setMutationError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const createTriggerRef = useRef<HTMLButtonElement>(null)
  const actionTriggerRef = useRef<HTMLElement | null>(null)
  const firstInputRef = useRef<HTMLInputElement>(null)
  const confirmToggleRef = useRef<HTMLButtonElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try { setDirectory(await adapter.load()) }
    catch (error) { setDirectory(null); setLoadError(messageForError(error)) }
    finally { setLoading(false) }
  }, [adapter])

  useEffect(() => {
    let active = true
    void adapter.load().then((nextDirectory) => {
      if (active) setDirectory(nextDirectory)
    }).catch((error: unknown) => {
      if (active) { setDirectory(null); setLoadError(messageForError(error)) }
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [adapter])

  const specialtiesById = useMemo(() => new Map((directory?.specialties ?? []).map((item) => [item.id, item])), [directory?.specialties])
  const visibleDoctors = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('es-PE')
    return (directory?.doctors ?? []).filter((doctor) => {
      const specialties = doctor.specialtyIds.map((id) => specialtiesById.get(id)?.name ?? '').join(' ')
      const matchesQuery = !normalized || `${doctorName(doctor)} ${specialties}`.toLocaleLowerCase('es-PE').includes(normalized)
      const matchesActive = activeFilter === 'all' || (activeFilter === 'active' ? doctor.active : !doctor.active)
      const matchesAccess = accessFilter === 'all' || (accessFilter === 'pending' ? doctor.mustChangePassword : !doctor.mustChangePassword)
      const matchesSpecialty = specialtyFilter === 'all' || doctor.specialtyIds.includes(specialtyFilter)
      return matchesQuery && matchesActive && matchesAccess && matchesSpecialty
    })
  }, [activeFilter, accessFilter, directory?.doctors, query, specialtiesById, specialtyFilter])

  const closeDialogs = useCallback(() => {
    if (busyRef.current) return
    setCreateOpen(false)
    setEditing(null)
    setToggleTarget(null)
    setMutationError('')
  }, [])
  const resolveActionReturnFocus = useCallback(() => actionTriggerRef.current, [])

  const verifiedRefresh = async (successMessage: string) => {
    try {
      setDirectory(await adapter.load())
      setCreateOpen(false)
      setEditing(null)
      setToggleTarget(null)
      setMutationError('')
      setFeedback(successMessage)
    } catch {
      setMutationError('El servicio respondió, pero no pudimos verificar el estado final. Cierra este diálogo y actualiza el directorio antes de repetir la acción.')
    }
  }

  const submitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setMutationError(''); setFeedback('')
    const form = new FormData(event.currentTarget)
    const firstName = String(form.get('firstName') ?? '').trim()
    const lastName = String(form.get('lastName') ?? '').trim()
    const email = String(form.get('email') ?? '').trim()
    const specialtyIds = form.getAll('specialties').map(String)
    if (!firstName || !lastName || !/^\S+@\S+\.\S+$/.test(email) || !specialtyIds.length) {
      setMutationError('Completa nombres, un correo válido y al menos una especialidad activa.')
      firstInputRef.current?.focus()
      return
    }
    busyRef.current = true; setBusy(true)
    try {
      await adapter.create({ email, firstName, lastName, specialtyIds })
      await verifiedRefresh('Profesional creado. Se envió una invitación de acceso inicial; no se generó ni mostró ninguna contraseña.')
    } catch (error) { setMutationError(messageForError(error)) }
    finally { busyRef.current = false; setBusy(false) }
  }

  const submitEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editing) return
    setMutationError(''); setFeedback('')
    const form = new FormData(event.currentTarget)
    const firstName = String(form.get('firstName') ?? '').trim()
    const lastName = String(form.get('lastName') ?? '').trim()
    const specialtyIds = form.getAll('specialties').map(String)
    if (!firstName || !lastName || !specialtyIds.length) {
      setMutationError('Completa nombres y selecciona al menos una especialidad activa.')
      firstInputRef.current?.focus()
      return
    }
    busyRef.current = true; setBusy(true)
    try {
      await adapter.update({ doctorId: editing.doctorId, firstName, lastName, specialtyIds })
      await verifiedRefresh('Los datos del profesional se actualizaron correctamente.')
    } catch (error) { setMutationError(messageForError(error)) }
    finally { busyRef.current = false; setBusy(false) }
  }

  const submitToggle = async () => {
    if (!toggleTarget) return
    setMutationError(''); setFeedback(''); busyRef.current = true; setBusy(true)
    const nextActive = !toggleTarget.active
    try {
      await adapter.setActive(toggleTarget.doctorId, nextActive)
      await verifiedRefresh(nextActive ? 'El profesional fue activado para futuras reservas.' : 'El profesional fue desactivado para futuras reservas; su historial se conserva.')
    } catch (error) { setMutationError(messageForError(error)) }
    finally { busyRef.current = false; setBusy(false) }
  }

  const openEdit = (doctor: AdminDoctor, trigger: HTMLElement) => {
    actionTriggerRef.current = trigger; setMutationError(''); setEditing(doctor)
  }
  const openToggle = (doctor: AdminDoctor, trigger: HTMLElement) => {
    actionTriggerRef.current = trigger; setMutationError(''); setToggleTarget(doctor)
  }

  return <section className="admin-doctors-page">
    <PageHeading />
    <div className="panel role-panel admin-doctor-panel">
      <div className="admin-toolbar admin-doctor-toolbar">
        <div className="search-box">
          <Search aria-hidden="true" />
          <label className="sr-only" htmlFor="admin-doctor-search">Buscar por nombre o especialidad</label>
          <input id="admin-doctor-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nombre o especialidad" />
          <DictationButton label="búsqueda de profesionales" targetId="admin-doctor-search" />
        </div>
        <Button ref={createTriggerRef} onClick={() => { setMutationError(''); setFeedback(''); setCreateOpen(true) }}><Plus aria-hidden="true" />Nuevo profesional</Button>
      </div>

      <div className="admin-doctor-filters" aria-label="Filtros del directorio">
        <label>Estado operativo
          <select value={activeFilter} onChange={(event) => setActiveFilter(event.target.value as ActiveFilter)}>
            <option value="all">Todos</option><option value="active">Activos</option><option value="inactive">Inactivos</option>
          </select>
        </label>
        <label>Estado de cuenta
          <select value={accessFilter} onChange={(event) => setAccessFilter(event.target.value as AccessFilter)}>
            <option value="all">Todos</option><option value="pending">Acceso pendiente</option><option value="ready">Cuenta activada</option>
          </select>
        </label>
        <label>Especialidad
          <select value={specialtyFilter} onChange={(event) => setSpecialtyFilter(event.target.value)}>
            <option value="all">Todas</option>{(directory?.specialties ?? []).map((item) => <option value={item.id} key={item.id}>{item.name}{item.active ? '' : ' (inactiva)'}</option>)}
          </select>
        </label>
      </div>

      {feedback ? <p className="notice notice--success admin-doctor-feedback" role="status"><ShieldCheck aria-hidden="true" />{feedback}</p> : null}
      {loading ? <div className="agenda-state admin-doctor-view-state" aria-busy="true" aria-live="polite"><RefreshCw className="spin" aria-hidden="true" /><h2>Cargando profesionales…</h2><p>Consultamos el directorio administrativo protegido.</p></div> : null}
      {!loading && loadError ? <div className="agenda-state admin-doctor-view-state" role="alert"><AlertTriangle aria-hidden="true" /><h2>No pudimos cargar el directorio</h2><p>{loadError}</p><Button onClick={() => void load()}><RefreshCw aria-hidden="true" />Reintentar</Button></div> : null}
      {!loading && !loadError && directory?.doctors.length === 0 ? <div className="agenda-state admin-doctor-view-state"><UserRoundX aria-hidden="true" /><h2>Aún no hay profesionales</h2><p>Crea el primero mediante el acceso inicial seguro.</p><Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Nuevo profesional</Button></div> : null}
      {!loading && !loadError && directory && directory.doctors.length > 0 && visibleDoctors.length === 0 ? <div className="agenda-state admin-doctor-view-state"><Search aria-hidden="true" /><h2>Sin resultados</h2><p>Cambia la búsqueda o limpia los filtros para ver otros profesionales.</p><Button variant="secondary" onClick={() => { setQuery(''); setActiveFilter('all'); setAccessFilter('all'); setSpecialtyFilter('all') }}>Limpiar filtros</Button></div> : null}

      {!loading && !loadError && visibleDoctors.length > 0 ? <>
        <p className="admin-doctor-count" role="status">{visibleDoctors.length} {visibleDoctors.length === 1 ? 'profesional visible' : 'profesionales visibles'}</p>
        <div className="responsive-table admin-doctor-table">
          <table>
            <caption className="sr-only">Directorio administrativo de profesionales</caption>
            <thead><tr><th scope="col">Profesional</th><th scope="col">Especialidades</th><th scope="col">Estado operativo</th><th scope="col">Estado de cuenta</th><th scope="col">Acciones</th></tr></thead>
            <tbody>{visibleDoctors.map((doctor) => <tr key={doctor.doctorId}>
              <td data-label="Profesional"><strong>{doctorName(doctor)}</strong></td>
              <td data-label="Especialidades"><div className="admin-specialty-tags">{doctor.specialtyIds.map((id) => <span key={id}>{specialtiesById.get(id)?.name ?? 'Especialidad no disponible'}</span>)}</div></td>
              <td data-label="Estado operativo"><StateBadge doctor={doctor} /></td>
              <td data-label="Estado de cuenta"><AccessBadge doctor={doctor} /></td>
              <td data-label="Acciones"><div className="admin-doctor-actions">
                <Button variant="secondary" onClick={(event) => openEdit(doctor, event.currentTarget)}><Edit3 aria-hidden="true" />Editar</Button>
                <Button variant="ghost" onClick={(event) => openToggle(doctor, event.currentTarget)}>{doctor.active ? <Ban aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}{doctor.active ? 'Desactivar' : 'Activar'}</Button>
              </div></td>
            </tr>)}</tbody>
          </table>
        </div>
      </> : null}
    </div>

    <Modal open={createOpen} title="Nuevo profesional" descriptionId="create-doctor-description" onClose={closeDialogs} initialFocusRef={firstInputRef} returnFocusRef={createTriggerRef}>
      <p id="create-doctor-description" className="modal-lead">La cuenta se crea mediante una operación administrativa segura y recibe una invitación de un solo uso.</p>
      <form onSubmit={(event) => void submitCreate(event)} noValidate>
        <DoctorFields firstInputRef={firstInputRef} />
        <div className="field"><label htmlFor="admin-doctor-email">Correo institucional o personal</label><div className="input-shell"><input id="admin-doctor-email" name="email" type="email" inputMode="email" autoComplete="off" required maxLength={254} /><DictationButton label="correo del profesional" targetId="admin-doctor-email" format="email" /></div></div>
        <SpecialtyChecklist specialties={directory?.specialties ?? []} />
        {mutationError ? <p className="notice notice--error" role="alert">{mutationError}</p> : null}
        <p className="form-boundary"><ShieldCheck aria-hidden="true" /> Nunca se solicita ni muestra una contraseña. El profesional deberá completar su acceso inicial.</p>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={closeDialogs} disabled={busy}>Cancelar</Button><Button type="submit" loading={busy}>Crear y enviar acceso</Button></div>
      </form>
    </Modal>

    <Modal open={!!editing} title={editing ? `Editar a ${doctorName(editing)}` : 'Editar profesional'} descriptionId="edit-doctor-description" onClose={closeDialogs} initialFocusRef={firstInputRef} resolveReturnFocus={resolveActionReturnFocus}>
      <p id="edit-doctor-description" className="modal-lead">Actualiza nombres y asociaciones. El historial de citas protegido nunca se elimina.</p>
      {editing ? <form onSubmit={(event) => void submitEdit(event)} noValidate>
        <DoctorFields doctor={editing} firstInputRef={firstInputRef} />
        <SpecialtyChecklist specialties={directory?.specialties ?? []} selected={editing.specialtyIds} />
        {mutationError ? <p className="notice notice--error" role="alert">{mutationError}</p> : null}
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={closeDialogs} disabled={busy}>Cancelar</Button><Button type="submit" loading={busy}>Guardar cambios</Button></div>
      </form> : null}
    </Modal>

    <Modal open={!!toggleTarget} title={toggleTarget?.active ? 'Desactivar profesional' : 'Activar profesional'} descriptionId="toggle-doctor-description" onClose={closeDialogs} initialFocusRef={confirmToggleRef} resolveReturnFocus={resolveActionReturnFocus}>
      {toggleTarget ? <>
        <div className="admin-confirmation-icon" aria-hidden="true">{toggleTarget.active ? <AlertTriangle /> : <CheckCircle2 />}</div>
        <p id="toggle-doctor-description">{toggleTarget.active
          ? `¿Desactivar a ${doctorName(toggleTarget)}? Dejará de aparecer para nuevas reservas, pero su cuenta, agenda e historial se conservarán.`
          : `¿Activar a ${doctorName(toggleTarget)}? Volverá a estar disponible para futuras reservas compatibles.`}</p>
        {mutationError ? <p className="notice notice--error" role="alert">{mutationError}</p> : null}
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={closeDialogs} disabled={busy}>Cancelar</Button><Button ref={confirmToggleRef} variant={toggleTarget.active ? 'danger' : 'primary'} type="button" loading={busy} onClick={() => void submitToggle()}>{toggleTarget.active ? 'Sí, desactivar' : 'Sí, activar'}</Button></div>
      </> : null}
    </Modal>
  </section>
}
