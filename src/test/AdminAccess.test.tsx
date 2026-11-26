import { act, cleanup, render, screen } from '@testing-library/react'
import type { Session } from '@supabase/supabase-js'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../app/providers/AuthProvider'
import { RoleLayout } from '../components/layout/RoleLayout'
import { RequireAdmin } from '../features/auth/RequireAdmin'
import type { AccessibilityPreferencesRow, PatientAccount, PatientAccountAdapter, PatientProfile } from '../services/supabase/patientAccountAdapter'

const userId = '11111111-1111-4111-8111-111111111111'
const session = { user: { id: userId } } as unknown as Session
const preferences: AccessibilityPreferencesRow = { user_id: userId, preset: 'standard', font_scale: 1, high_contrast: false, large_cursor: false, magnifier_enabled: false, guided_reading: false, reduced_motion: false, simple_mode: false, colorblind_mode: false, keyboard_enhancements: false, voice_control: false, updated_at: '2026-11-25' }
const profile = (role: PatientProfile['role'], gate = false): PatientProfile => ({ id: userId, first_name: 'Ada', last_name: 'Administradora', phone: null, role, must_change_password: gate, created_at: '2026-11-25', updated_at: '2026-11-25' })
const account = (role: PatientProfile['role'], gate = false): PatientAccount => ({ profile: profile(role, gate), preferences })

function accountAdapter(role: PatientProfile['role'] = 'admin', gate = false, overrides: Partial<PatientAccountAdapter> = {}): PatientAccountAdapter {
  return {
    getSession: vi.fn().mockResolvedValue(session),
    onAuthStateChange: vi.fn().mockReturnValue(() => undefined),
    signUp: vi.fn().mockResolvedValue(null),
    signIn: vi.fn().mockResolvedValue(session),
    signOut: vi.fn().mockResolvedValue(undefined),
    requestPasswordReset: vi.fn().mockResolvedValue(undefined),
    updatePassword: vi.fn().mockResolvedValue(undefined),
    loadAccount: vi.fn().mockResolvedValue(account(role, gate)),
    updateProfile: vi.fn().mockResolvedValue(profile(role, gate)),
    updatePreferences: vi.fn().mockResolvedValue(preferences),
    ...overrides,
  }
}

function renderAccess(adapter: PatientAccountAdapter, route = '/administracion/medicos') {
  return render(<MemoryRouter initialEntries={[route]}><AuthProvider adapter={adapter}><Routes>
    <Route path="/login" element={<h1>Ingreso real</h1>} />
    <Route path="/acceso-denegado" element={<h1>Acceso denegado</h1>} />
    <Route element={<RequireAdmin />}><Route path="/administracion/medicos" element={<h1>Gestión protegida</h1>} /></Route>
  </Routes></AuthProvider></MemoryRouter>)
}

afterEach(cleanup)

describe('guardia real de Administración', () => {
  it('no monta la gestión mientras la cuenta sigue cargando', async () => {
    let resolve!: (value: PatientAccount) => void
    const pending = new Promise<PatientAccount>((done) => { resolve = done })
    renderAccess(accountAdapter('admin', false, { loadAccount: vi.fn().mockReturnValue(pending) }))

    expect(screen.getByRole('heading', { name: /verificando tu cuenta/i })).toBeInTheDocument()
    expect(screen.queryByText('Gestión protegida')).not.toBeInTheDocument()
    await act(async () => { resolve(account('admin')); await pending })
    expect(await screen.findByRole('heading', { name: 'Gestión protegida' })).toBeInTheDocument()
  })

  it('redirige una sesión ausente al login sin montar la gestión', async () => {
    renderAccess(accountAdapter('admin', false, { getSession: vi.fn().mockResolvedValue(null) }))
    expect(await screen.findByRole('heading', { name: 'Ingreso real' })).toBeInTheDocument()
    expect(screen.queryByText('Gestión protegida')).not.toBeInTheDocument()
  })

  it.each(['patient', 'doctor'] as const)('deniega el rol %s aunque esté autenticado', async (role) => {
    renderAccess(accountAdapter(role))
    expect(await screen.findByRole('heading', { name: 'Acceso denegado' })).toBeInTheDocument()
    expect(screen.queryByText('Gestión protegida')).not.toBeInTheDocument()
  })

  it('deniega un Admin con gate obligatorio activo', async () => {
    renderAccess(accountAdapter('admin', true))
    expect(await screen.findByRole('heading', { name: 'Acceso denegado' })).toBeInTheDocument()
    expect(screen.queryByText('Gestión protegida')).not.toBeInTheDocument()
  })

  it('autoriza únicamente al Admin verificado sin gate', async () => {
    renderAccess(accountAdapter('admin'))
    expect(await screen.findByRole('heading', { name: 'Gestión protegida' })).toBeInTheDocument()
  })

  it('presenta el shell administrativo con identidad real y sin sesión demo', async () => {
    render(<MemoryRouter initialEntries={['/administracion/medicos']}><AuthProvider adapter={accountAdapter('admin')}><Routes>
      <Route element={<RequireAdmin />}><Route path="/administracion" element={<RoleLayout appRole="admin" />}><Route path="medicos" element={<h1>Directorio real</h1>} /></Route></Route>
      <Route path="/acceso-denegado" element={<h1>Acceso denegado</h1>} />
    </Routes></AuthProvider></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: 'Directorio real' })).toBeInTheDocument()
    expect(screen.getByText('Ada Administradora')).toBeInTheDocument()
    expect(screen.getByText(/sesión administrativa verificada/i)).toBeInTheDocument()
    expect(screen.queryByText(/modo administración · demo/i)).not.toBeInTheDocument()
  })
})
