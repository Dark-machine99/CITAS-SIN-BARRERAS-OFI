import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import type { Database } from '../../types/database'

export type AdminDoctorErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  | 'DOCTOR_NOT_FOUND'
  | 'INVALID_SPECIALTY'
  | 'SPECIALTY_IN_USE'
  | 'EMAIL_ALREADY_EXISTS'
  | 'PROVISIONING_FAILED'
  | 'NETWORK_ERROR'
  | 'INTERNAL_ERROR'

export interface AdminDoctor {
  doctorId: string
  firstName: string
  lastName: string
  active: boolean
  mustChangePassword: boolean
  specialtyIds: string[]
}

export interface AdminDoctorSpecialty {
  id: string
  name: string
  active: boolean
}

export interface AdminDoctorDirectory {
  doctors: AdminDoctor[]
  specialties: AdminDoctorSpecialty[]
}

export interface CreateAdminDoctorInput {
  email: string
  firstName: string
  lastName: string
  specialtyIds: string[]
}

export interface UpdateAdminDoctorInput {
  doctorId: string
  firstName: string
  lastName: string
  specialtyIds: string[]
}

export interface AdminDoctorAdapter {
  load: () => Promise<AdminDoctorDirectory>
  create: (input: CreateAdminDoctorInput) => Promise<void>
  update: (input: UpdateAdminDoctorInput) => Promise<AdminDoctor>
  setActive: (doctorId: string, active: boolean) => Promise<AdminDoctor>
}

type AdminDoctorClient = Pick<SupabaseClient<Database>, 'from' | 'functions' | 'rpc'>
type UnknownRecord = Record<string, unknown>

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const domainCodes = new Set<AdminDoctorErrorCode>([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'INVALID_INPUT',
  'DOCTOR_NOT_FOUND',
  'INVALID_SPECIALTY',
  'SPECIALTY_IN_USE',
  'EMAIL_ALREADY_EXISTS',
  'PROVISIONING_FAILED',
])

export class AdminDoctorError extends Error {
  constructor(public readonly code: AdminDoctorErrorCode) {
    super('No pudimos completar la gestión del profesional.')
    this.name = 'AdminDoctorError'
  }
}

const isRecord = (value: unknown): value is UnknownRecord => typeof value === 'object' && value !== null && !Array.isArray(value)
const isUuid = (value: unknown): value is string => typeof value === 'string' && uuidPattern.test(value)

function parseSpecialtyIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => !isUuid(item))) throw new AdminDoctorError('INTERNAL_ERROR')
  const ids = value as string[]
  if (new Set(ids).size !== ids.length) throw new AdminDoctorError('INTERNAL_ERROR')
  return ids.toSorted()
}

function parseDoctor(value: unknown): AdminDoctor {
  if (!isRecord(value)
    || !isUuid(value.doctor_id)
    || typeof value.first_name !== 'string' || !value.first_name.trim()
    || typeof value.last_name !== 'string' || !value.last_name.trim()
    || typeof value.active !== 'boolean'
    || typeof value.must_change_password !== 'boolean') {
    throw new AdminDoctorError('INTERNAL_ERROR')
  }
  return {
    doctorId: value.doctor_id,
    firstName: value.first_name.trim(),
    lastName: value.last_name.trim(),
    active: value.active,
    mustChangePassword: value.must_change_password,
    specialtyIds: parseSpecialtyIds(value.specialty_ids),
  }
}

function parseMutation(value: unknown): AdminDoctor {
  if (!isRecord(value)) throw new AdminDoctorError('INTERNAL_ERROR')
  if (value.ok === true && isRecord(value.data)) return parseDoctor(value.data)
  if (value.ok === false && isRecord(value.error) && typeof value.error.code === 'string') {
    const code = value.error.code as AdminDoctorErrorCode
    throw new AdminDoctorError(domainCodes.has(code) ? code : 'INTERNAL_ERROR')
  }
  throw new AdminDoctorError('INTERNAL_ERROR')
}

function parseCreate(value: unknown): void {
  if (!isRecord(value)) throw new AdminDoctorError('INTERNAL_ERROR')
  if (value.ok === true && isRecord(value.data)
    && isUuid(value.data.profile_id)
    && isUuid(value.data.doctor_id)
    && value.data.role === 'doctor'
    && value.data.must_change_password === true) {
    parseSpecialtyIds(value.data.specialty_ids)
    return
  }
  if (value.ok === false && isRecord(value.error) && typeof value.error.code === 'string') {
    const code = value.error.code as AdminDoctorErrorCode
    throw new AdminDoctorError(domainCodes.has(code) ? code : 'INTERNAL_ERROR')
  }
  throw new AdminDoctorError('INTERNAL_ERROR')
}

function transportError(error: unknown): AdminDoctorError {
  if (isRecord(error) && (error.code === 'PGRST301' || error.code === 'UNAUTHORIZED' || error.status === 401)) return new AdminDoctorError('UNAUTHORIZED')
  if (isRecord(error) && (error.code === '42501' || error.code === 'FORBIDDEN' || error.status === 403)) return new AdminDoctorError('FORBIDDEN')
  return new AdminDoctorError('NETWORK_ERROR')
}

async function functionError(error: unknown): Promise<AdminDoctorError> {
  if (isRecord(error) && error.context instanceof Response) {
    try {
      const body: unknown = await error.context.clone().json()
      if (isRecord(body) && body.ok === false && isRecord(body.error) && typeof body.error.code === 'string') {
        const code = body.error.code as AdminDoctorErrorCode
        if (domainCodes.has(code)) return new AdminDoctorError(code)
      }
    } catch {
      // The response body is intentionally discarded; internal details never reach the UI.
    }
    return transportError({ status: error.context.status })
  }
  return transportError(error)
}

function validateCreateInput(input: CreateAdminDoctorInput) {
  if (!emailPattern.test(input.email) || input.email.length > 254) throw new AdminDoctorError('INVALID_INPUT')
  validateNamesAndSpecialties(input.firstName, input.lastName, input.specialtyIds)
}

function validateNamesAndSpecialties(firstName: string, lastName: string, specialtyIds: string[]) {
  if (!firstName.trim() || firstName.trim().length > 100
    || !lastName.trim() || lastName.trim().length > 100
    || specialtyIds.length < 1 || specialtyIds.length > 50
    || specialtyIds.some((id) => !isUuid(id))
    || new Set(specialtyIds).size !== specialtyIds.length) {
    throw new AdminDoctorError('INVALID_INPUT')
  }
}

export function createAdminDoctorAdapter(client: AdminDoctorClient): AdminDoctorAdapter {
  return {
    async load() {
      try {
        const [doctorsResult, specialtiesResult] = await Promise.all([
          client.from('admin_doctor_directory')
            .select('doctor_id, first_name, last_name, active, must_change_password, specialty_ids'),
          client.from('specialties').select('id, name, active').order('name', { ascending: true }),
        ])
        if (doctorsResult.error) throw transportError(doctorsResult.error)
        if (specialtiesResult.error) throw transportError(specialtiesResult.error)
        const specialties = (specialtiesResult.data ?? []).map((row) => {
          if (!isUuid(row.id) || !row.name.trim() || typeof row.active !== 'boolean') throw new AdminDoctorError('INTERNAL_ERROR')
          return { id: row.id, name: row.name.trim(), active: row.active }
        })
        const doctors = (doctorsResult.data ?? [])
          .map(parseDoctor)
          .sort((left, right) => `${left.firstName} ${left.lastName}`.localeCompare(`${right.firstName} ${right.lastName}`, 'es-PE', { sensitivity: 'base' }))
        return { doctors, specialties }
      } catch (error) {
        if (error instanceof AdminDoctorError) throw error
        throw transportError(error)
      }
    },

    async create(input) {
      const normalized = {
        email: input.email.trim().toLowerCase(),
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        specialtyIds: input.specialtyIds.toSorted(),
      }
      validateCreateInput(normalized)
      try {
        const { data, error } = await client.functions.invoke('admin-create-doctor', { body: normalized })
        if (error) throw await functionError(error)
        parseCreate(data)
      } catch (error) {
        if (error instanceof AdminDoctorError) throw error
        throw transportError(error)
      }
    },

    async update(input) {
      if (!isUuid(input.doctorId)) throw new AdminDoctorError('INVALID_INPUT')
      validateNamesAndSpecialties(input.firstName, input.lastName, input.specialtyIds)
      try {
        const { data, error } = await client.rpc('update_admin_doctor', {
          p_doctor_id: input.doctorId,
          p_first_name: input.firstName.trim(),
          p_last_name: input.lastName.trim(),
          p_specialty_ids: input.specialtyIds.toSorted(),
        })
        if (error) throw transportError(error)
        return parseMutation(data)
      } catch (error) {
        if (error instanceof AdminDoctorError) throw error
        throw transportError(error)
      }
    },

    async setActive(doctorId, active) {
      if (!isUuid(doctorId) || typeof active !== 'boolean') throw new AdminDoctorError('INVALID_INPUT')
      try {
        const { data, error } = await client.rpc('set_admin_doctor_active', { p_doctor_id: doctorId, p_active: active })
        if (error) throw transportError(error)
        return parseMutation(data)
      } catch (error) {
        if (error instanceof AdminDoctorError) throw error
        throw transportError(error)
      }
    },
  }
}

export const adminDoctorAdapter = createAdminDoctorAdapter(supabase)
