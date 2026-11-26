import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminDoctorsPage } from '../features/admin/AdminDoctorsPage'
import { AdminDoctorError, type AdminDoctor, type AdminDoctorAdapter, type AdminDoctorDirectory } from '../services/supabase/adminDoctorAdapter'

const doctorId = '11111111-1111-4111-8111-111111111111'
const secondDoctorId = '22222222-2222-4222-8222-222222222222'
const cardiologyId = '33333333-3333-4333-8333-333333333333'
const neurologyId = '44444444-4444-4444-8444-444444444444'
const doctors: AdminDoctor[] = [
  { doctorId, firstName: 'Lucía', lastName: 'Torres', active: true, mustChangePassword: true, specialtyIds: [cardiologyId] },
  { doctorId: secondDoctorId, firstName: 'Mario', lastName: 'Vega', active: false, mustChangePassword: false, specialtyIds: [neurologyId] },
]
const directory: AdminDoctorDirectory = {
  doctors,
  specialties: [
    { id: cardiologyId, name: 'Cardiología', active: true },
    { id: neurologyId, name: 'Neurología', active: true },
  ],
}

function adapter(overrides: Partial<AdminDoctorAdapter> = {}): AdminDoctorAdapter {
  return {
    load: vi.fn().mockResolvedValue(directory),
    create: vi.fn().mockResolvedValue(undefined),
    update: vi.fn().mockResolvedValue(doctors[0]),
    setActive: vi.fn().mockResolvedValue({ ...doctors[0], active: false }),
    ...overrides,
  }
}

const renderPage = (value: AdminDoctorAdapter) => render(<MemoryRouter><AdminDoctorsPage adapter={value} /></MemoryRouter>)

afterEach(cleanup)

describe('ADM-02 gestión real de profesionales', () => {
  it('mantiene el directorio oculto durante loading y muestra los estados textuales resueltos', async () => {
    let resolve!: (value: AdminDoctorDirectory) => void
    const pending = new Promise<AdminDoctorDirectory>((done) => { resolve = done })
    renderPage(adapter({ load: vi.fn().mockReturnValue(pending) }))

    expect(screen.getByRole('heading', { name: /cargando profesionales/i })).toBeInTheDocument()
    expect(screen.queryByText('Lucía Torres')).not.toBeInTheDocument()
    await act(async () => { resolve(directory); await pending })

    expect(await screen.findByText('Lucía Torres')).toBeInTheDocument()
    expect(screen.getByText('Activo')).toBeInTheDocument()
    expect(screen.getByText('Acceso inicial pendiente')).toBeInTheDocument()
    expect(screen.getAllByText('Cuenta activada')).toHaveLength(2)
  })

  it('distingue vacío real, error recuperable y reintento sin datos parciales', async () => {
    const user = userEvent.setup()
    const load = vi.fn()
      .mockRejectedValueOnce(new AdminDoctorError('NETWORK_ERROR'))
      .mockResolvedValueOnce({ ...directory, doctors: [] })
    renderPage(adapter({ load }))

    expect(await screen.findByRole('heading', { name: /no pudimos cargar el directorio/i })).toBeInTheDocument()
    expect(screen.queryByText('Lucía Torres')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /reintentar/i }))

    expect(await screen.findByRole('heading', { name: /aún no hay profesionales/i })).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('busca por especialidad, combina filtros y permite limpiarlos', async () => {
    const user = userEvent.setup()
    renderPage(adapter())
    await screen.findByText('Lucía Torres')

    await user.type(screen.getByLabelText(/buscar por nombre o especialidad/i), 'Neurología')
    expect(screen.getByText('Mario Vega')).toBeInTheDocument()
    expect(screen.queryByText('Lucía Torres')).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Estado operativo'), 'active')
    expect(screen.getByRole('heading', { name: /sin resultados/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /limpiar filtros/i }))

    expect(screen.getByText('Lucía Torres')).toBeInTheDocument()
    expect(screen.getByText('Mario Vega')).toBeInTheDocument()
  })

  it('crea por el adaptador, verifica el directorio y anuncia solo la invitación segura', async () => {
    const user = userEvent.setup()
    const created: AdminDoctor = { doctorId: '55555555-5555-4555-8555-555555555555', firstName: 'Elena', lastName: 'Ríos', active: true, mustChangePassword: true, specialtyIds: [cardiologyId] }
    const value = adapter({ load: vi.fn().mockResolvedValueOnce(directory).mockResolvedValueOnce({ ...directory, doctors: [...doctors, created] }) })
    renderPage(value)
    await screen.findByText('Lucía Torres')

    await user.click(screen.getByRole('button', { name: /nuevo profesional/i }))
    await user.type(screen.getByLabelText('Nombres'), 'Elena')
    await user.type(screen.getByLabelText('Apellidos'), 'Ríos')
    await user.type(screen.getByLabelText(/correo institucional/i), 'elena@example.test')
    await user.click(screen.getByRole('checkbox', { name: 'Cardiología' }))
    await user.click(screen.getByRole('button', { name: /crear y enviar acceso/i }))

    expect(value.create).toHaveBeenCalledWith({ email: 'elena@example.test', firstName: 'Elena', lastName: 'Ríos', specialtyIds: [cardiologyId] })
    expect(await screen.findByText('Elena Ríos')).toBeInTheDocument()
    expect(screen.getByText(/profesional creado\. se envió una invitación de acceso inicial/i)).toBeInTheDocument()
    expect(screen.queryByText(/contraseña temporal|token|jwt/i)).not.toBeInTheDocument()
  })

  it('mantiene el diálogo abierto y no anuncia éxito ante conflicto de edición', async () => {
    const user = userEvent.setup()
    const value = adapter({ update: vi.fn().mockRejectedValue(new AdminDoctorError('SPECIALTY_IN_USE')) })
    renderPage(value)
    await screen.findByText('Lucía Torres')

    await user.click(screen.getAllByRole('button', { name: /^editar$/i })[0]!)
    const dialog = screen.getByRole('dialog', { name: /editar a lucía torres/i })
    await user.clear(within(dialog).getByLabelText('Nombres'))
    await user.type(within(dialog).getByLabelText('Nombres'), 'Luciana')
    await user.click(within(dialog).getByRole('button', { name: /guardar cambios/i }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/historial de citas/i)
    expect(screen.queryByText(/se actualizaron correctamente/i)).not.toBeInTheDocument()
    expect(value.load).toHaveBeenCalledTimes(1)
  })

  it('no anuncia éxito parcial si la mutación responde pero falla la verificación posterior', async () => {
    const user = userEvent.setup()
    const value = adapter({ load: vi.fn().mockResolvedValueOnce(directory).mockRejectedValueOnce(new AdminDoctorError('NETWORK_ERROR')) })
    renderPage(value)
    await screen.findByText('Lucía Torres')

    await user.click(screen.getByRole('button', { name: /nuevo profesional/i }))
    await user.type(screen.getByLabelText('Nombres'), 'Elena')
    await user.type(screen.getByLabelText('Apellidos'), 'Ríos')
    await user.type(screen.getByLabelText(/correo institucional/i), 'elena@example.test')
    await user.click(screen.getByRole('checkbox', { name: 'Cardiología' }))
    await user.click(screen.getByRole('button', { name: /crear y enviar acceso/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/no pudimos verificar el estado final/i)
    expect(screen.getByRole('dialog', { name: /nuevo profesional/i })).toBeInTheDocument()
    expect(screen.queryByText(/profesional creado\. se envió/i)).not.toBeInTheDocument()
    expect(value.create).toHaveBeenCalledTimes(1)
  })

  it('cancela sin mutar y luego exige confirmación explícita para desactivar', async () => {
    const user = userEvent.setup()
    const value = adapter({ load: vi.fn().mockResolvedValueOnce(directory).mockResolvedValueOnce({ ...directory, doctors: [{ ...doctors[0]!, active: false }, doctors[1]!] }) })
    renderPage(value)
    await screen.findByText('Lucía Torres')

    const trigger = screen.getByRole('button', { name: /^desactivar$/i })
    await user.click(trigger)
    expect(screen.getByRole('dialog', { name: /desactivar profesional/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^cancelar$/i }))
    expect(value.setActive).not.toHaveBeenCalled()
    expect(trigger).toHaveFocus()

    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: /sí, desactivar/i }))
    expect(value.setActive).toHaveBeenCalledWith(doctorId, false)
    expect(await screen.findByText(/fue desactivado para futuras reservas/i)).toBeInTheDocument()
  })

  it('permite cancelar el alta sin crear ni conservar datos del formulario', async () => {
    const user = userEvent.setup()
    const value = adapter()
    renderPage(value)
    await screen.findByText('Lucía Torres')

    await user.click(screen.getByRole('button', { name: /nuevo profesional/i }))
    await user.type(screen.getByLabelText('Nombres'), 'Dato efímero')
    await user.click(screen.getByRole('button', { name: /^cancelar$/i }))

    expect(value.create).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /nuevo profesional/i }))
    expect(screen.getByLabelText('Nombres')).toHaveValue('')
  })
})
