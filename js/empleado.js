import { CLAVES, TIPOS_PRECIO, VALIDEZ_COTIZACION_DIAS, PREFIJO_COTIZACION_EMPLEADO } from "./config.js";
import { REGLA_IVA, TEXTO_IVA_INCLUIDO } from "./precios.js";
import {
  leerLocal, guardarLocal, calcularTotales, filtrarProductos, ordenarProductos, valoresUnicos,
  limpiarTexto, generarId, estadoCotizacion
} from "./datos.js";
import { CLAVE_CATALOGO_EMPLEADOS, CLAVE_COTIZACIONES_EMPLEADOS, bajarClave, guardarClave } from "./nube.js";
import { protegerEmpleado, cerrarSesion, nombreCortoDe } from "./auth.js";
import { iniciarHeader, crearFichaUsuario } from "./header.js";
import { generarPDFCotizacion } from "./pdf-cotizacion.js";
import {
  el, icono, botonIcono, crearLogo, iniciarTema, animarEntrada, toast, confirmar, abrirModal,
  crearSkeletons, estadoVacio, crearTarjetaProducto, construirDetalleProducto, configurarListaProductos,
  crearListaPaginada, conRetraso, formatoCOP, formatoNumero, filasTotales, imagenProducto
} from "./ui.js";

const sesion = protegerEmpleado();
const $ = s => document.querySelector(s);
const SECCIONES = ["productos", "cotizaciones"];
const FILTROS_INICIALES = { texto: "", referencia: "", linea: "Todas", existencia: "con", categoria: "" };
const CARRITO_VACIO = { items: [], tipoPrecio: "publico" };
const formatoFechaCorta = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", year: "numeric" });
const fechaCorta = iso => formatoFechaCorta.format(new Date(iso));

let productos = [];
let tienda = undefined;
let filtros = { ...FILTROS_INICIALES };
let carrito = { ...CARRITO_VACIO, ...leerLocal(CLAVES.carritoEmpleado, {}) };
let cotizaciones = [];
let header = null;
const dom = {};

const lista = crearListaPaginada({
  contenedor: $("#lista-productos"),
  botonMas: $("#cargar-mas"),
  crearTarjeta: (p, i) => crearTarjetaProducto(p, { rol: "empleado", indice: i }),
  vacio: () => estadoVacio({ titulo: "No encontramos productos", mensaje: "Prueba con otras palabras o quita filtros." })
});

async function iniciar() {
  if (!sesion) return;
  $("#logo").replaceWith(crearLogo({ enlace: "#productos" }));
  iniciarTema();
  document.querySelectorAll(".lupa").forEach(b => b.append(icono("buscar")));
  $("#ficha-usuario").replaceWith(crearFichaUsuario({
    nombre: sesion.nombre, nombreCorto: nombreCortoDe(sesion), usuario: sesion.usuario, rol: "Empleado",
    opciones: [{ tema: true }, { separador: true }, { icono: "salir", texto: "Cerrar sesión", peligro: true, alElegir: pedirCierre }]
  }));
  header = iniciarHeader({
    header: $("#header"), nav: $("#nav"), botonMenu: $("#boton-menu"),
    usuario: el("div", { class: "panel-menu-usuario" },
      el("span", { class: "avatar", "aria-hidden": "true" }, sesion.nombre.slice(0, 2).toUpperCase()),
      el("div", {}, el("strong", {}, sesion.nombre), el("small", {}, "Empleado"))),
    accion: el("button", { type: "button", class: "panel-menu-fila panel-menu-salir", onclick: pedirCierre }, icono("salir"), "Cerrar sesión")
  });

  construirCarrito();
  configurarEventos();
  navegar(location.hash.replace("#", ""), false);

  $("#lista-productos").replaceChildren(...crearSkeletons(5));
  try {
    const catalogo = await bajarClave(CLAVE_CATALOGO_EMPLEADOS);
    if (!catalogo?.productos?.length) throw new Error("Todavía no hay precios publicados. Pide a un administrador que entre al panel.");
    productos = catalogo.productos;
    tienda = catalogo.tienda;
    if (catalogo.generado) $("#info-precios").textContent = `Precios al público y al por mayor, actualizados el ${fechaCorta(catalogo.generado)}. Usa AGREGAR para armar una cotización.`;
  } catch (error) {
    mostrarError(error.message);
    return;
  }
  actualizarPreciosCarrito();
  pintarCategorias();
  pintarProductos();
  cargarCotizaciones();
}

async function pedirCierre() {
  if (await confirmar({ titulo: "Cerrar sesión", mensaje: "¿Quieres cerrar la sesión?", aceptar: "Cerrar sesión" })) cerrarSesion("login.html");
}

function mostrarError(mensaje) {
  $("#lista-productos").replaceChildren(el("div", { class: "tarjeta tarjeta-relleno panel-error-excel", role: "alert" },
    el("h2", {}, "No se pudieron cargar los productos"),
    el("p", {}, mensaje),
    el("button", { type: "button", class: "boton boton-secundario", onclick: () => location.reload() }, "Reintentar")));
}

function navegar(seccion, animar = true) {
  if (!SECCIONES.includes(seccion)) seccion = "productos";
  document.querySelectorAll("main > section[data-seccion]").forEach(s => {
    const activa = s.dataset.seccion === seccion;
    s.hidden = !activa;
    if (activa && animar) animarEntrada(s);
  });
  header.marcarActiva(seccion);
  if (location.hash !== `#${seccion}`) history.replaceState(null, "", `#${seccion}`);
}

function pintarCategorias() {
  const base = filtros.linea === "Todas" ? productos : productos.filter(p => p.linea === filtros.linea);
  const categorias = valoresUnicos(base, "categoria");
  if (filtros.categoria && !categorias.includes(filtros.categoria)) filtros.categoria = "";
  const select = $("#filtro-categoria");
  select.replaceChildren(el("option", { value: "" }, "Todas"), ...categorias.map(c => el("option", { value: c }, c)));
  select.value = filtros.categoria;
}

function pintarProductos() {
  const resultado = ordenarProductos(filtrarProductos(productos, filtros), "az");
  $("#contador-resultados").textContent = `${formatoNumero(resultado.length)} producto${resultado.length === 1 ? "" : "s"}`;
  lista.mostrar(resultado);
}

function marcarSegmentado(grupo, valor) {
  grupo.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.valor === valor)));
}

function configurarEventos() {
  window.addEventListener("hashchange", () => navegar(location.hash.replace("#", "")));
  const buscar = conRetraso(() => {
    filtros.texto = $("#buscar-texto").value;
    filtros.referencia = $("#buscar-referencia").value;
    pintarProductos();
  }, 220);
  $("#buscar-texto").addEventListener("input", buscar);
  $("#buscar-referencia").addEventListener("input", buscar);
  $("#filtro-linea").addEventListener("click", e => {
    const b = e.target.closest("button[data-valor]");
    if (!b) return;
    filtros.linea = b.dataset.valor;
    marcarSegmentado($("#filtro-linea"), filtros.linea);
    pintarCategorias();
    pintarProductos();
  });
  $("#filtro-existencia").addEventListener("click", e => {
    const b = e.target.closest("button[data-valor]");
    if (!b) return;
    filtros.existencia = b.dataset.valor;
    marcarSegmentado($("#filtro-existencia"), filtros.existencia);
    pintarProductos();
  });
  $("#filtro-categoria").addEventListener("change", e => { filtros.categoria = e.target.value; pintarProductos(); });

  configurarListaProductos($("#lista-productos"), {
    construirDetalle: id => construirDetalleProducto(productos.find(p => p.id === id), { rol: "cliente", lista: productos }),
    alAccion: (accion, id, objetivo, tarjeta) => {
      if (accion === "agregar") agregar(id, Number(tarjeta.querySelector(".cantidad-valor")?.value) || 1);
      if (accion === "ir-producto") irAProducto(id);
    }
  });

  $("#abrir-carrito").addEventListener("click", () => abrirCarrito(true));
  $("#recargar-cotizaciones").addEventListener("click", cargarCotizaciones);
  $("#lista-cotizaciones").addEventListener("click", e => {
    const boton = e.target.closest("[data-accion]");
    if (!boton) return;
    const id = boton.closest("[data-id]").dataset.id;
    if (boton.dataset.accion === "pdf") descargarPDF(id);
    if (boton.dataset.accion === "eliminar") eliminarCotizacion(id);
  });
}

function irAProducto(id) {
  const producto = productos.find(p => p.id === id);
  if (!producto) return;
  filtros = { ...FILTROS_INICIALES, referencia: producto.referencia, existencia: "todos" };
  $("#buscar-texto").value = "";
  $("#buscar-referencia").value = producto.referencia;
  marcarSegmentado($("#filtro-linea"), filtros.linea);
  marcarSegmentado($("#filtro-existencia"), filtros.existencia);
  pintarCategorias();
  pintarProductos();
  window.scrollTo({ top: 0, behavior: "auto" });
}

const precioSegun = (producto, tipo) => (tipo === "mayorista" ? producto.precioMayor ?? producto.precioPublico : producto.precioPublico);

function guardarCarrito() {
  guardarLocal(CLAVES.carritoEmpleado, carrito);
  pintarCarrito();
}

function actualizarPreciosCarrito() {
  carrito.items = carrito.items
    .map(item => {
      const producto = productos.find(p => p.id === item.productoId);
      if (!producto) return null;
      return { ...item, nombre: producto.nombre, referencia: producto.referencia, aplicaIva: producto.aplicaIva, precio: precioSegun(producto, carrito.tipoPrecio) };
    })
    .filter(Boolean);
  guardarCarrito();
}

function agregar(id, cantidad) {
  const producto = productos.find(p => p.id === id);
  if (!producto?.precioPublico) return;
  const existente = carrito.items.find(i => i.productoId === id);
  const total = Math.min(producto.stock, (existente?.cantidad ?? 0) + cantidad);
  if (total <= (existente?.cantidad ?? 0)) {
    toast(`No hay más unidades de "${producto.nombre}".`, "advertencia");
    return;
  }
  if (existente) existente.cantidad = total;
  else carrito.items.push({
    productoId: id, referencia: producto.referencia, nombre: producto.nombre,
    precio: precioSegun(producto, carrito.tipoPrecio), aplicaIva: producto.aplicaIva, costo: null,
    cantidad: total, descuento: 0
  });
  guardarCarrito();
  toast(`"${producto.nombre}" agregado al carrito.`, "exito", 2000);
}

function construirCarrito() {
  dom.contador = el("span", { class: "carrito-contador", "aria-hidden": "true" }, "0");
  dom.pestana = el("button", { type: "button", class: "carrito-pestana", "aria-controls": "panel-carrito", "aria-expanded": "false", onclick: () => abrirCarrito(true) },
    icono("carrito"), dom.contador);
  dom.items = el("div", { class: "carrito-items" });
  dom.tipoPrecio = el("div", { class: "segmentado", role: "group", "aria-label": "Tipo de precio" },
    ...Object.entries(TIPOS_PRECIO).map(([valor, texto]) => el("button", { type: "button", dataset: { valor }, "aria-pressed": "false" }, texto)));
  dom.tipoPrecio.addEventListener("click", e => {
    const b = e.target.closest("button[data-valor]");
    if (!b) return;
    carrito.tipoPrecio = b.dataset.valor;
    actualizarPreciosCarrito();
  });
  dom.totales = el("dl", { class: "carrito-totales" });
  dom.vaciar = el("button", { type: "button", class: "boton boton-secundario", onclick: vaciarCarrito }, "Vaciar");
  dom.generar = el("button", { type: "button", class: "boton boton-acento", onclick: abrirDatosCliente }, "Generar cotización");
  dom.panel = el("aside", { class: "panel-carrito", id: "panel-carrito", role: "dialog", "aria-labelledby": "titulo-carrito", inert: true },
    el("div", { class: "carrito-cabecera" }, el("h2", { id: "titulo-carrito" }, "Cotización"),
      botonIcono("cerrar", "Cerrar carrito", { onclick: () => abrirCarrito(false) })),
    dom.items,
    el("div", { class: "carrito-resumen" },
      el("div", { class: "campo carrito-descuento" }, el("span", { class: "etiqueta" }, "Precio"), dom.tipoPrecio),
      dom.totales,
      el("div", { class: "carrito-botones" }, dom.vaciar, dom.generar)));
  dom.fondo = el("div", { class: "carrito-fondo", onclick: () => abrirCarrito(false) });
  document.body.append(dom.pestana, dom.fondo, dom.panel);

  dom.items.addEventListener("click", e => {
    const boton = e.target.closest("[data-accion]");
    if (!boton) return;
    const id = boton.closest("[data-id]").dataset.id;
    const item = carrito.items.find(i => i.productoId === id);
    if (!item) return;
    if (boton.dataset.accion === "mas") cambiarCantidad(id, item.cantidad + 1);
    if (boton.dataset.accion === "menos") cambiarCantidad(id, item.cantidad - 1);
    if (boton.dataset.accion === "quitar") cambiarCantidad(id, 0);
  });
  dom.items.addEventListener("change", e => {
    const fila = e.target.closest("[data-id]");
    if (fila && e.target.matches(".carrito-cantidad")) cambiarCantidad(fila.dataset.id, Math.round(Number(e.target.value) || 0));
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && dom.panel.classList.contains("abierto") && !document.querySelector(".modal-fondo")) abrirCarrito(false);
  });
  pintarCarrito();
}

function abrirCarrito(abrir) {
  dom.panel.classList.toggle("abierto", abrir);
  dom.fondo.classList.toggle("visible", abrir);
  dom.panel.inert = !abrir;
  dom.pestana.setAttribute("aria-expanded", String(abrir));
  if (abrir) requestAnimationFrame(() => dom.panel.querySelector(".boton-icono")?.focus());
  else if (dom.panel.contains(document.activeElement)) dom.pestana.focus();
}

function cambiarCantidad(id, cantidad) {
  const producto = productos.find(p => p.id === id);
  if (cantidad <= 0) carrito.items = carrito.items.filter(i => i.productoId !== id);
  else {
    const item = carrito.items.find(i => i.productoId === id);
    item.cantidad = Math.min(cantidad, producto?.stock ?? cantidad);
  }
  guardarCarrito();
}

async function vaciarCarrito() {
  if (!carrito.items.length) return;
  if (!await confirmar({ titulo: "Vaciar carrito", mensaje: "Se quitarán todos los productos del carrito.", aceptar: "Vaciar", peligro: true })) return;
  carrito = { ...CARRITO_VACIO, items: [] };
  guardarCarrito();
}

function pintarCarrito() {
  dom.contador.textContent = formatoNumero(carrito.items.length);
  dom.contador.hidden = !carrito.items.length;
  dom.pestana.setAttribute("aria-label", `Abrir carrito (${carrito.items.length} productos)`);
  dom.tipoPrecio.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.valor === carrito.tipoPrecio)));
  dom.generar.disabled = !carrito.items.length;
  dom.vaciar.disabled = !carrito.items.length;
  const totales = calcularTotales(carrito.items, 0, REGLA_IVA.redondeado);
  dom.items.replaceChildren(...(carrito.items.length
    ? carrito.items.map((item, i) => filaCarrito(item, totales.lineas[i]))
    : [estadoVacio({ titulo: "Carrito vacío", mensaje: "Usa el botón AGREGAR de los productos para armar una cotización." })]));
  dom.totales.replaceChildren(...filasTotales(totales).flatMap(f => {
    const clase = f.tipo === "total" ? "total" : f.tipo === "nota-iva" ? "nota-iva" : "";
    return [el("dt", { class: clase }, f.etiqueta), el("dd", { class: `numero ${clase}` }, formatoCOP(f.valor))];
  }));
}

function filaCarrito(item, linea) {
  const producto = productos.find(p => p.id === item.productoId);
  const maximo = producto?.stock ?? item.cantidad;
  return el("div", { class: "carrito-item", dataset: { id: item.productoId } },
    el("img", { src: imagenProducto(producto ?? { linea: "Bicicleta" }), alt: "", width: 56, height: 56 }),
    el("div", { class: "carrito-item-info" },
      el("strong", {}, item.nombre),
      el("span", { class: "texto-suave" }, `${item.referencia} · ${formatoCOP(item.precio)} c/u${item.aplicaIva ? ` · ${TEXTO_IVA_INCLUIDO}` : ""}`)),
    botonIcono("eliminar", `Quitar ${item.nombre}`, { class: "pequeno", dataset: { accion: "quitar" } }),
    el("div", { class: "carrito-item-controles" },
      el("div", { class: "cantidad" },
        el("button", { type: "button", "aria-label": "Restar una unidad", dataset: { accion: "menos" } }, "−"),
        el("input", { type: "number", class: "carrito-cantidad", min: 0, max: maximo, value: item.cantidad, "aria-label": `Cantidad de ${item.nombre}` }),
        el("button", { type: "button", "aria-label": "Sumar una unidad", dataset: { accion: "mas" }, disabled: item.cantidad >= maximo }, "+")),
      el("span", { class: "carrito-subtotal numero" }, formatoCOP(linea.neto))));
}

function abrirDatosCliente() {
  if (!carrito.items.length) return;
  const campo = (id, etiqueta, control, ancho = false) => {
    control.id = id;
    return el("div", { class: `campo ${ancho ? "ancho-completo" : ""}` }, el("label", { for: id }, etiqueta), control);
  };
  const c = {
    nombre: el("input", { class: "entrada", type: "text", required: true, maxLength: 120, autocomplete: "off" }),
    telefono: el("input", { class: "entrada", type: "tel", maxLength: 30 }),
    documento: el("input", { class: "entrada", type: "text", maxLength: 30 }),
    validez: el("input", { class: "entrada", type: "number", min: 1, max: 365, value: VALIDEZ_COTIZACION_DIAS }),
    observaciones: el("textarea", { class: "entrada", rows: 3, maxLength: 600 })
  };
  const error = el("p", { class: "campo-error", role: "alert" });
  const totales = calcularTotales(carrito.items, 0, REGLA_IVA.redondeado);
  abrirModal({
    titulo: "Generar cotización",
    contenido: el("form", { class: "form-grilla", novalidate: true, onsubmit: e => e.preventDefault() },
      campo("cot-cliente", "Cliente *", c.nombre, true),
      campo("cot-telefono", "Teléfono", c.telefono),
      campo("cot-documento", "Cédula / NIT (opcional)", c.documento),
      campo("cot-validez", "Validez (días)", c.validez),
      el("div", { class: "campo" }, el("span", { class: "etiqueta" }, "Total"), el("strong", { class: "numero", style: { fontSize: "20px" } }, formatoCOP(totales.total))),
      campo("cot-observaciones", "Observaciones", c.observaciones, true),
      el("div", { class: "ancho-completo" }, error)),
    acciones: [
      { texto: "Cancelar", clase: "boton-secundario" },
      {
        texto: "Generar cotización", clase: "boton-acento",
        alHacerClic: async api => {
          if (!c.nombre.value.trim()) {
            error.textContent = "Escribe el nombre del cliente.";
            c.nombre.focus();
            return false;
          }
          const boton = api.pie.querySelector(".boton-acento");
          boton.disabled = true;
          try {
            const cotizacion = await crearCotizacionEmpleado({
              cliente: { nombre: limpiarTexto(c.nombre.value), telefono: limpiarTexto(c.telefono.value), documento: limpiarTexto(c.documento.value) },
              validezDias: Math.max(1, Math.round(Number(c.validez.value) || VALIDEZ_COTIZACION_DIAS)),
              observaciones: limpiarTexto(c.observaciones.value)
            });
            carrito = { ...CARRITO_VACIO, items: [] };
            guardarCarrito();
            abrirCarrito(false);
            toast(`Cotización ${cotizacion.numero} creada.`, "exito");
            descargarPDF(cotizacion.id);
            navegar("cotizaciones");
          } catch (e) {
            error.textContent = `No se pudo guardar: ${e.message}`;
            boton.disabled = false;
            return false;
          }
        }
      }
    ]
  });
}

async function leerRegistro() {
  const valor = await bajarClave(CLAVE_COTIZACIONES_EMPLEADOS);
  return { consecutivo: valor?.consecutivo ?? 0, lista: Array.isArray(valor?.lista) ? valor.lista : [] };
}

async function crearCotizacionEmpleado({ cliente, validezDias, observaciones }) {
  const registro = await leerRegistro();
  const consecutivo = registro.consecutivo + 1;
  const fecha = new Date().toISOString();
  const vence = new Date(fecha);
  vence.setDate(vence.getDate() + validezDias);
  const items = carrito.items.map(i => ({
    productoId: i.productoId, referencia: i.referencia, nombre: i.nombre, precio: Number(i.precio) || 0,
    aplicaIva: i.aplicaIva === true, costo: null, cantidad: Number(i.cantidad) || 0, descuento: 0
  }));
  const { lineas, costo, utilidad, utilidadCompleta, ...totales } = calcularTotales(items, 0, REGLA_IVA.redondeado);
  const cotizacion = {
    id: generarId(), numero: `${PREFIJO_COTIZACION_EMPLEADO}${String(consecutivo).padStart(4, "0")}`, fecha,
    cliente, validezDias, venceEl: vence.toISOString(), observaciones,
    tipoPrecio: carrito.tipoPrecio === "mayorista" ? "mayorista" : "publico",
    reglaIva: REGLA_IVA.redondeado, items, descuentoGeneral: 0, totales,
    estado: "Enviada", admin: sesion.nombre, usuario: sesion.usuario, creado: fecha
  };
  await guardarClave(CLAVE_COTIZACIONES_EMPLEADOS, { consecutivo, lista: [cotizacion, ...registro.lista] });
  cotizaciones = [cotizacion, ...registro.lista];
  pintarCotizaciones();
  return cotizacion;
}

async function cargarCotizaciones() {
  const contenedor = $("#lista-cotizaciones");
  try {
    cotizaciones = (await leerRegistro()).lista;
    pintarCotizaciones();
  } catch (e) {
    contenedor.replaceChildren(el("p", { class: "campo-error", role: "alert" }, `No se pudieron cargar las cotizaciones: ${e.message}`));
  }
}

function pintarCotizaciones() {
  const contenedor = $("#lista-cotizaciones");
  if (!cotizaciones.length) {
    contenedor.replaceChildren(estadoVacio({ titulo: "Aún no hay cotizaciones", mensaje: "Agrega productos al carrito y pulsa “Generar cotización”." }));
    return;
  }
  contenedor.replaceChildren(el("div", { class: "tarjeta tabla-cotizaciones-contenedor" },
    el("table", { class: "tabla-simple tabla-cotizaciones" },
      el("thead", {}, el("tr", {},
        el("th", {}, "Número"), el("th", {}, "Cliente"), el("th", {}, "Fecha"), el("th", { class: "num" }, "Total"),
        el("th", {}, "Estado"), el("th", {}, el("span", { class: "solo-lector" }, "Acciones")))),
      el("tbody", {}, cotizaciones.map(filaCotizacion)))));
}

function filaCotizacion(c) {
  return el("tr", { dataset: { id: c.id } },
    el("td", { "data-titulo": "Número" }, el("strong", {}, c.numero)),
    el("td", { "data-titulo": "Cliente" }, el("div", { style: { fontWeight: 600 } }, c.cliente.nombre),
      c.cliente.telefono ? el("div", { class: "texto-suave" }, c.cliente.telefono) : null,
      c.tipoPrecio === "mayorista" ? el("span", { class: "chip chip-negro" }, "Por mayor") : null),
    el("td", { "data-titulo": "Fecha" }, fechaCorta(c.fecha), el("div", { class: "texto-suave" }, `Vence ${fechaCorta(c.venceEl)}`)),
    el("td", { class: "num", "data-titulo": "Total" }, el("strong", {}, formatoCOP(c.totales.total))),
    el("td", { "data-titulo": "Estado" }, estadoCotizacion(c)),
    el("td", { class: "acciones-fila" },
      botonIcono("descargar", `PDF de ${c.numero}`, { class: "pequeno", dataset: { accion: "pdf" } }),
      botonIcono("eliminar", `Eliminar ${c.numero}`, { class: "pequeno peligro", dataset: { accion: "eliminar" } })));
}

function descargarPDF(id) {
  const c = cotizaciones.find(x => x.id === id);
  if (!c) return;
  try {
    generarPDFCotizacion(c, tienda).save(`${c.numero}.pdf`);
  } catch (e) {
    console.error(e);
    toast(e.message, "error");
  }
}

async function eliminarCotizacion(id) {
  const c = cotizaciones.find(x => x.id === id);
  if (!c) return;
  if (!await confirmar({ titulo: `Eliminar ${c.numero}`, mensaje: "La cotización se borrará para todos.", aceptar: "Eliminar", peligro: true })) return;
  try {
    const registro = await leerRegistro();
    const restantes = registro.lista.filter(x => x.id !== id);
    await guardarClave(CLAVE_COTIZACIONES_EMPLEADOS, { consecutivo: registro.consecutivo, lista: restantes });
    cotizaciones = restantes;
    pintarCotizaciones();
    toast(`${c.numero} eliminada.`, "exito", 2500);
  } catch (e) {
    toast(`No se pudo eliminar: ${e.message}`, "error");
  }
}

iniciar();
