import { calcularTotales, reglaIvaDe, obtenerConfiguracion } from "./datos.js";
import { nuevoPDF, cuadroPDF, tablaPDF, totalesPDF, piePDF, pdfTexto, pdfCOP, fechaPDF, formatoNumero } from "./ui.js";

export function generarPDFCotizacion(cotizacion, tienda = obtenerConfiguracion().tienda) {
  const { doc, ancho, margen } = nuevoPDF({ titulo: "COTIZACIÓN", numero: cotizacion.numero, tienda });

  let y = cuadroPDF(doc, {
    x: margen, y: 42, ancho: ancho - margen * 2,
    columnas: [
      [["Cliente", cotizacion.cliente.nombre], ["Teléfono", cotizacion.cliente.telefono], ["CC / NIT", cotizacion.cliente.documento]],
      [["Emitida", fechaPDF(cotizacion.fecha)], ["Válida hasta", fechaPDF(cotizacion.venceEl)], ["Atendió", cotizacion.admin],
        ...(cotizacion.tipoPrecio === "mayorista" ? [["Precios", "Al por mayor"]] : [])]
    ]
  });

  const { lineas } = calcularTotales(cotizacion.items, cotizacion.descuentoGeneral, reglaIvaDe(cotizacion));
  y = tablaPDF(doc, {
    y: y + 6, margen,
    cabecera: ["Ref.", "Producto", "Cant.", "Precio und", "Desc.", "Subtotal"],
    filas: cotizacion.items.map((i, n) => [
      pdfTexto(i.referencia), pdfTexto(i.nombre), formatoNumero(i.cantidad), pdfCOP(i.precio),
      i.descuento ? `${i.descuento} %` : "—", pdfCOP(lineas[n].neto)
    ]),
    columnas: { 0: { cellWidth: 22 }, 2: { halign: "right", cellWidth: 14 }, 3: { halign: "right", cellWidth: 28 }, 4: { halign: "right", cellWidth: 15 }, 5: { halign: "right", cellWidth: 30 } }
  });

  if (y > doc.internal.pageSize.getHeight() - 60) { doc.addPage(); y = 20; }
  y = totalesPDF(doc, y + 8, cotizacion.totales, { ancho, margen });

  if (cotizacion.observaciones) {
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.text("Observaciones", margen, y + 2);
    doc.setFont("helvetica", "normal");
    doc.text(doc.splitTextToSize(pdfTexto(cotizacion.observaciones), ancho - margen * 2), margen, y + 7);
  }
  piePDF(doc, `Precios en pesos colombianos. Cotización válida hasta el ${fechaPDF(cotizacion.venceEl)}, sujeta a disponibilidad de inventario.`);
  return doc;
}
