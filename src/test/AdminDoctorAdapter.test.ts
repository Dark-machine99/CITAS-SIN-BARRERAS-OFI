import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminDoctorError, createAdminDoctorAdapter } from '../services/supabase/adminDoctorAdapter'

const doctorId = '11111111-1111-4111-8111-111111111111'
const profileId = '22222222-2222-4222-8222-222222222222'
const cardiologyId = '33333333-3333-4333-8333-333333333333'
const neurologyId = '44444444-4444-4444-8444-444444444444'

const doctorRow = {
  doctor_id: doctorId,
  first_name: 'Lucía',
  last_name: 'Torres',
  active: true,
  must_change_password: true,
  specialty_ids: [cardiologyId],
}

const mutationResult = (overrides: Record<string, unknown> = {}) => ({ ok: true, data: { ...doctorRow, ...overrides } })

function client(overrides: { doctorResult?: unknown; specialtyResult?: unknown; invoke?: unknown; rpc?: unknown } = {}) {
  const doctorResult = overrides.doctorResult ?? { data: [doctorRow], error: null }
  const specialtyResult = overrides.specialtyResult ?? { data: [{ id: cardiologyId, name: 'Cardiología', active: true }, { id: neurologyId, name: 'Neurología', active: false }], error: null }
  const from = vi.fn((table: string) => table === 'admin_doctor_directory'
    ? { select: vi.fn().mockResolvedValue(doctorResult) }
    : { select: vi.fn().mockReturnValue({ order: vi.fn().mockResolvedValue(specialtyResult) }) })
  return {
    from,
    functions: { invoke: vi.fn().mockResolvedValue(overrides.invoke ?? { data: { ok: true, data: { profile_id: profileId, doctor_id: doctorId, role: 'doctor', must_change_password: true, specialty_ids: [cardiologyId] } }, error: null }) },
    rpc: vi.fn().mockResolvedValue(overrides.rpc ?? { data: mutationResult(), error: null }),
  }
}

afterEach(() => vi.restoreAllMocks())

describe('adaptador Supabase de gestión administrativa de médicos', () => {
  it('carga y normaliza únicamente el directorio y especialidades autorizados', async () => {
    const mock = client()
    const result = await createAdminDoctorAdapter(mock as never).load()

    expect(result.doctors).toEqual([{ doctorId, firstName: 'Lucía', lastName: 'Torres', active: true, mustChangePassword: true, specialtyIds: [cardiologyId] }])
    expect(result.specialties).toHaveLength(2)
    expect(mock.from).toHaveBeenCalledWith('admin_doctor_directory')
    expect(mock.from).toHaveBeenCalledWith('specialties')
  })

  it('invoca el alta exclusivamente por admin-create-doctor con el payload permitido', async () => {
    const mock = client()
    await createAdminDoctorAdapter(mock as never).create({ email: ' MEDICO@EXAMPLE.TEST ', firstName: ' Lucía ', lastName: ' Torres ', specialtyIds: [cardiologyId] })

    expect(mock.functions.invoke).toHaveBeenCalledWith('admin-create-doctor', { body: { email: 'medico@example.test', firstName: 'Lucía', lastName: 'Torres', specialtyIds: [cardiologyId] } })
    expect(mock.rpc).not.toHaveBeenCalled()
  })

  it('ignora cualquier secreto inesperado sin persistirlo ni registrarlo', async () => {
    const mock = client({ invoke: { data: { ok: true, data: { profile_id: profileId, doctor_id: doctorId, role: 'doctor', must_change_password: true, specialty_ids: [cardiologyId], temporary_password: 'Nunca-persistir', token: 'jwt-privado' } }, error: null } })
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await createAdminDoctorAdapter(mock as never).create({ email: 'medico@example.test', firstName: 'Lucía', lastName: 'Torres', specialtyIds: [cardiologyId] })

    expect(storage).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('edita por update_admin_doctor y conserva la respuesta tipada', async () => {
    const mock = client({ rpc: { data: mutationResult({ first_name: 'Luciana', specialty_ids: [neurologyId, cardiologyId] }), error: null } })
    const result = await createAdminDoctorAdapter(mock as never).update({ doctorId, firstName: ' Luciana ', lastName: ' Torres ', specialtyIds: [neurologyId, cardiologyId] })

    expect(mock.rpc).toHaveBeenCalledWith('update_admin_doctor', { p_doctor_id: doctorId, p_first_name: 'Luciana', p_last_name: 'Torres', p_specialty_ids: [cardiologyId, neurologyId] })
    expect(result.firstName).toBe('Luciana')
    expect(result.specialtyIds).toEqual([cardiologyId, neurologyId])
  })

  it('activa o desactiva únicamente por set_admin_doctor_active', async () => {
    const mock = client({ rpc: { data: mutationResult({ active: false }), error: null } })
    const result = await createAdminDoctorAdapter(mock as never).setActive(doctorId, false)

    expect(mock.rpc).toHaveBeenCalledWith('set_admin_doctor_active', { p_doctor_id: doctorId, p_active: false })
    expect(result.active).toBe(false)
  })

  it('preserva códigos de dominio de RPC y sanea detalles internos', async () => {
    const mock = client({ rpc: { data: { ok: false, error: { code: 'SPECIALTY_IN_USE', detail: 'private SQL' } }, error: null } })
    await expect(createAdminDoctorAdapter(mock as never).update({ doctorId, firstName: 'Lucía', lastName: 'Torres', specialtyIds: [cardiologyId] }))
      .rejects.toMatchObject({ code: 'SPECIALTY_IN_USE' })
  })

  it('extrae el código seguro de un error HTTP de Edge Function', async () => {
    const context = new Response(JSON.stringify({ ok: false, error: { code: 'EMAIL_ALREADY_EXISTS', detail: 'private' } }), { status: 409, headers: { 'content-type': 'application/json' } })
    const mock = client({ invoke: { data: null, error: { context } } })
    await expect(createAdminDoctorAdapter(mock as never).create({ email: 'medico@example.test', firstName: 'Lucía', lastName: 'Torres', specialtyIds: [cardiologyId] }))
      .rejects.toEqual(new AdminDoctorError('EMAIL_ALREADY_EXISTS'))
  })

  it('rechaza filas incompletas sin exponer datos parciales', async () => {
    const mock = client({ doctorResult: { data: [{ ...doctorRow, first_name: null }], error: null } })
    await expect(createAdminDoctorAdapter(mock as never).load()).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
  })
})
