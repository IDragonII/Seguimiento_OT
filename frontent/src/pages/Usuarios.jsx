import { useEffect, useState } from 'react'
import { Pencil, Power, PowerOff, RefreshCw } from 'lucide-react'
import { api } from '../api/api'
import Modal from '../components/Modal'

const VACIO = { nombres: '', apellidos: '', email: '', password: '', rol: '' }

const ROLES = ['ADMIN', 'FACTIBILIZADOR', 'INSTALADOR', 'TECNICO', 'TECNICO_JEFE', 'CONSULTOR']

export default function Usuarios() {
  const [usuarios, setUsuarios] = useState([])
  const [error, setError] = useState('')
  const [mensajeOk, setMensajeOk] = useState('')
  const [form, setForm] = useState(VACIO)
  const [editandoId, setEditandoId] = useState(null)
  const [formAbierto, setFormAbierto] = useState(false)

  const sesion = api.getUsuario()
  const esAdmin = sesion?.rol === 'ADMIN'

  const [resetUsuario, setResetUsuario] = useState(null)
  const [resetPassword, setResetPassword] = useState('')
  const [resetError, setResetError] = useState('')
  const [resetEnviando, setResetEnviando] = useState(false)

  function cargar() {
    api
      .get('/usuarios')
      .then(setUsuarios)
      .catch((err) => setError(err.message))
  }

  useEffect(() => {
    cargar()
  }, [])

  async function guardar(e) {
    e.preventDefault()
    setError('')
    setMensajeOk('')
    try {
      const payload = {
        nombres: form.nombres,
        apellidos: form.apellidos,
        email: form.email,
        rol: form.rol,
        ...(form.password ? { password: form.password } : {}),
      }
      if (editandoId) {
        await api.put(`/usuarios/${editandoId}`, payload)
        setMensajeOk('Usuario actualizado')
      } else {
        await api.post('/usuarios', payload)
        setMensajeOk('Usuario creado')
      }
      setForm(VACIO)
      setEditandoId(null)
      setFormAbierto(false)
      cargar()
    } catch (err) {
      setError(err.message)
    }
  }

  function editar(u) {
    setEditandoId(u.id)
    setForm({
      nombres: u.nombres,
      apellidos: u.apellidos,
      email: u.email,
      password: '',
      rol: u.rol?.nombre || '',
    })
    setFormAbierto(true)
  }

  function nuevo() {
    setEditandoId(null)
    setForm(VACIO)
    setFormAbierto(true)
  }

  function cancelar() {
    setFormAbierto(false)
    setEditandoId(null)
    setForm(VACIO)
  }

  async function cambiarEstado(u) {
    setError('')
    setMensajeOk('')
    try {
      await api.patch(`/usuarios/${u.id}/estado`, { activo: !u.activo })
      setMensajeOk(`Usuario ${u.activo ? 'desactivado' : 'activado'}`)
      cargar()
    } catch (err) {
      setError(err.message)
    }
  }

  function abrirReset(u) {
    setResetUsuario(u)
    setResetPassword('')
    setResetError('')
  }

  function cerrarReset() {
    setResetUsuario(null)
    setResetPassword('')
    setResetError('')
  }

  async function confirmarReset(e) {
    e.preventDefault()
    setResetError('')
    setResetEnviando(true)
    try {
      await api.post(`/usuarios/${resetUsuario.id}/reset`, { password: resetPassword })
      setMensajeOk(
        `Usuario ${resetUsuario.email} reiniciado: deberá actualizar sus datos al ingresar`
      )
      cerrarReset()
      cargar()
    } catch (err) {
      setResetError(err.message)
    } finally {
      setResetEnviando(false)
    }
  }

  return (
    <>
      <h1 className="page-title">Usuarios</h1>
      <p className="page-subtitle">Gestión de usuarios y roles del sistema</p>

      {error && <div className="alerta-error">{error}</div>}
      {mensajeOk && <div className="alerta-ok">{mensajeOk}</div>}

      {formAbierto && (
        <Modal
          titulo={editandoId ? `Editar usuario #${editandoId}` : 'Nuevo usuario'}
          onCerrar={cancelar}
          ancho={640}
        >
          <form className="formulario" onSubmit={guardar}>
            <div className="fila">
              <div>
                <label>Nombres</label>
                <input
                  value={form.nombres}
                  onChange={(e) => setForm({ ...form, nombres: e.target.value })}
                  required
                />
              </div>
              <div>
                <label>Apellidos</label>
                <input
                  value={form.apellidos}
                  onChange={(e) => setForm({ ...form, apellidos: e.target.value })}
                  required
                />
              </div>
            </div>
            <div className="fila">
              <div>
                <label>Correo electrónico</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </div>
              <div>
                <label>Rol</label>
                <select
                  value={form.rol}
                  onChange={(e) => setForm({ ...form, rol: e.target.value })}
                  required
                >
                  <option value="">Seleccione…</option>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label>Contraseña {editandoId && '(vacío = mantener)'}</label>
                <input
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  required={!editandoId}
                />
                {(!editandoId || form.password) && (
                  <small style={{ color: 'var(--muted)', fontSize: 12, display: 'block', marginTop: 4 }}>
                    El usuario deberá cambiar la contraseña en su primer ingreso.
                  </small>
                )}
              </div>
            </div>
            <div className="acciones">
              <button className="btn" type="submit">
                {editandoId ? 'Guardar cambios' : 'Crear usuario'}
              </button>
              <button className="btn btn-secundario" type="button" onClick={cancelar}>
                Cancelar
              </button>
            </div>
          </form>
        </Modal>
      )}

      {resetUsuario && (
        <Modal
          titulo={`Reiniciar usuario #${resetUsuario.id}`}
          onCerrar={cerrarReset}
          ancho={520}
        >
          <form className="formulario" onSubmit={confirmarReset}>
            <p style={{ marginBottom: 8 }}>
              <strong>
                {resetUsuario.nombres} {resetUsuario.apellidos}
              </strong>{' '}
              ({resetUsuario.email})
            </p>
            <p style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 12 }}>
              Al reiniciar, el usuario deberá iniciar sesión con la contraseña temporal que
              indique y el sistema le pedirá actualizar sus datos (nombre, email y contraseña)
              antes de continuar.
            </p>

            {resetError && (
              <div className="alerta-error" role="alert">
                {resetError}
              </div>
            )}

            <div className="fila">
              <div>
                <label>Contraseña temporal</label>
                <input
                  type="password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  required
                  autoFocus
                />
                <small style={{ color: 'var(--muted)', fontSize: 12, display: 'block', marginTop: 4 }}>
                  Mínimo 8 caracteres, una mayúscula y un número. Comuníquela al usuario.
                </small>
              </div>
            </div>

            <div className="acciones">
              <button className="btn btn-peligro" type="submit" disabled={resetEnviando}>
                {resetEnviando ? 'Reiniciando…' : 'Reiniciar'}
              </button>
              <button className="btn btn-secundario" type="button" onClick={cerrarReset}>
                Cancelar
              </button>
            </div>
          </form>
        </Modal>
      )}

      <div className="card">
        <div className="toolbar">
          <button className="btn" type="button" onClick={nuevo}>
            Nuevo usuario
          </button>
          <span style={{ color: 'var(--muted)', fontSize: 13 }}>
            {usuarios.length} usuario(s)
          </span>
        </div>
        {usuarios.length === 0 ? (
          <div className="vacio">No hay usuarios</div>
        ) : (
          <div className="tabla-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Nombre</th>
                <th>Correo</th>
                <th>Rol</th>
                <th>Estado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {usuarios.map((u) => (
                <tr key={u.id}>
                  <td data-label="#">{u.id}</td>
                  <td data-label="Nombre">
                    {u.nombres} {u.apellidos}
                  </td>
                  <td data-label="Correo">{u.email}</td>
                  <td data-label="Rol">
                    <span className="badge badge-rol">{u.rol?.nombre}</span>
                  </td>
                  <td data-label="Estado">
                    <span className={`badge ${u.activo ? 'badge-cerrado' : 'badge-descartada'}`}>
                      {u.activo ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td data-label="">
                    <div className="acciones-fila">
                      <button
                        type="button"
                        className="btn-icono"
                        title="Editar"
                        aria-label="Editar"
                        onClick={() => editar(u)}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        className={`btn-icono ${u.activo ? 'btn-icono-peligro' : ''}`}
                        title={u.activo ? 'Desactivar' : 'Activar'}
                        aria-label={u.activo ? 'Desactivar' : 'Activar'}
                        onClick={() => cambiarEstado(u)}
                      >
                        {u.activo ? <PowerOff size={16} /> : <Power size={16} />}
                      </button>
                      {esAdmin && u.id !== sesion?.id && (
                        <button
                          type="button"
                          className="btn-icono"
                          title="Reiniciar"
                          aria-label="Reiniciar"
                          onClick={() => abrirReset(u)}
                        >
                          <RefreshCw size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </>
  )
}
