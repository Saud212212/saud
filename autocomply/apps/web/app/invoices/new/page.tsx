import { Shell } from "../../shell";
import { InvoiceForm } from "./form";

export default function NewInvoicePage() {
  return (
    <Shell active="/invoices" title="فاتورة إلكترونية جديدة">
      <div className="max-w-3xl"><InvoiceForm /></div>
    </Shell>
  );
}
