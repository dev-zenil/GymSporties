import io

from reportlab.graphics import renderPDF
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from app.models.core import Store
from app.models.customer import Customer
from app.models.sales import Invoice


def build_invoice_pdf_bytes(inv: Invoice, store: Store | None, customer: Customer | None) -> io.BytesIO:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    width, height = A4

    # Header banner
    c.setFillColorRGB(0.0, 0.33, 0.33)
    c.rect(40, height - 92, width - 80, 52, fill=1, stroke=0)
    c.setFillColorRGB(1, 1, 1)
    c.setFont("Helvetica-Bold", 15)
    c.drawString(54, height - 62, (store.legal_name or store.name) if store else "Gym Sporties")
    c.setFont("Helvetica", 9)
    addr = ", ".join(filter(None, [store.address_line1, store.city, store.state, store.pincode])) if store else ""
    c.drawString(54, height - 78, f"{addr}  |  {store.phone or ''}")
    c.setFont("Helvetica-Bold", 11)
    c.drawRightString(width - 54, height - 62, "TAX INVOICE" if (store and store.is_gst_registered) else "RETAIL INVOICE")
    if store and store.is_gst_registered and store.gstin:
        c.setFont("Helvetica", 9)
        c.drawRightString(width - 54, height - 78, f"GSTIN: {store.gstin}")

    # Invoice & Customer Metadata + Embedded Invoice Number QR Code
    c.setFillColorRGB(0.1, 0.12, 0.12)
    y = height - 118
    c.setFont("Helvetica-Bold", 10)
    c.drawString(42, y, f"Invoice No: {inv.invoice_number}")
    c.setFont("Helvetica", 9.5)
    y -= 15
    c.drawString(42, y, f"Issued: {inv.issued_at.strftime('%d %b %Y, %I:%M:%S %p %Z')}")
    y -= 15
    c.drawString(42, y, f"Billed To: {(customer.full_name if customer else None) or 'Customer'}  |  {customer.mobile if customer else ''}")
    y -= 15
    c.drawString(42, y, f"Type: {inv.invoice_type}  |  Status: {inv.status}")

    # QR Code containing the Invoice Number (for instant POS/Return lookup)
    qr_widget = QrCodeWidget(inv.invoice_number)
    bounds = qr_widget.getBounds()
    qr_size = 64
    w_box = bounds[2] - bounds[0]
    h_box = bounds[3] - bounds[1]
    d = Drawing(qr_size, qr_size, transform=[qr_size / w_box, 0, 0, qr_size / h_box, 0, 0])
    d.add(qr_widget)
    renderPDF.draw(d, c, width - 108, height - 172)
    c.setFont("Helvetica", 7)
    c.drawCentredString(width - 76, height - 180, inv.invoice_number)

    # Table Header
    y = height - 196
    c.setFillColorRGB(0.94, 0.96, 0.95)
    c.rect(40, y - 6, width - 80, 20, fill=1, stroke=1)
    c.setFillColorRGB(0.1, 0.12, 0.12)
    c.setFont("Helvetica-Bold", 9)
    c.drawString(46, y, "Item & SKU")
    c.drawString(290, y, "HSN")
    c.drawRightString(360, y, "Qty")
    c.drawRightString(440, y, "Rate (INR)")
    c.drawRightString(width - 46, y, "Total (INR)")

    y -= 22
    c.setFont("Helvetica", 9)
    for it in inv.items:
        if y < 140:
            c.showPage()
            y = height - 60
        c.drawString(46, y, f"{it.name_snapshot[:40]} ({it.sku_snapshot})")
        c.drawString(290, y, it.hsn_snapshot or "-")
        c.drawRightString(360, y, str(it.quantity))
        c.drawRightString(440, y, f"{it.unit_applied_price_paise / 100:,.2f}")
        c.drawRightString(width - 46, y, f"{it.line_total_paise / 100:,.2f}")
        c.setStrokeColorRGB(0.85, 0.88, 0.88)
        c.line(40, y - 5, width - 40, y - 5)
        y -= 18

    # Totals summary
    y -= 12
    c.setStrokeColorRGB(0.2, 0.3, 0.3)
    c.line(300, y + 10, width - 40, y + 10)
    rows = [
        ("Subtotal (Regular)", f"INR {inv.subtotal_paise / 100:,.2f}"),
        ("Member Savings", f"- INR {inv.member_savings_paise / 100:,.2f}"),
        ("Discounts", f"- INR {inv.discount_paise / 100:,.2f}"),
    ]
    if store and store.is_gst_registered:
        rows.extend([
            ("Taxable Value", f"INR {inv.taxable_paise / 100:,.2f}"),
            ("GST Included", f"INR {inv.tax_paise / 100:,.2f}"),
        ])
    c.setFont("Helvetica", 9)
    for label, val in rows:
        c.drawString(305, y, label)
        c.drawRightString(width - 46, y, val)
        y -= 15

    y -= 4
    c.setFont("Helvetica-Bold", 11)
    c.drawString(305, y, "Total Payable")
    c.drawRightString(width - 46, y, f"INR {inv.total_paise / 100:,.2f}")
    y -= 16
    c.setFont("Helvetica", 9)
    c.drawString(305, y, f"Paid: INR {inv.paid_paise / 100:,.2f}")
    c.drawRightString(width - 46, y, f"Credit Due: INR {inv.credit_due_paise / 100:,.2f}")

    if store and store.receipt_footer:
        c.setFont("Helvetica-Oblique", 8.5)
        c.setFillColorRGB(0.4, 0.45, 0.45)
        c.drawCentredString(width / 2, 48, store.receipt_footer)

    c.save()
    buf.seek(0)
    return buf
