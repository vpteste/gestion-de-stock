import { productDisplayName } from '../lib/dashboard';
import { formatDateTime } from '../lib/dates';
import { formatMoney, formatQuantity } from '../lib/money';
import { PAYMENT_METHOD_LABELS } from '../services/exporters';
import type { Sale, Settings } from '../types';

export interface ReceiptViewProps {
  sale: Sale;
  settings: Settings;
}

/** Reçu de vente au format 80 mm, utilisé à l'écran et à l'impression. */
export function ReceiptView({ sale, settings }: ReceiptViewProps) {
  const currency = settings.currency;
  return (
    <article className="receipt-paper" aria-label={`Reçu ${sale.receiptNumber}`}>
      <header className="receipt-head">
        {settings.logo ? <img className="receipt-logo" src={settings.logo} alt="" /> : null}
        <p className="receipt-business">{settings.businessName}</p>
        {settings.address ? <p className="receipt-line">{settings.address}</p> : null}
        {settings.phone ? <p className="receipt-line">Tél. : {settings.phone}</p> : null}
        {settings.email ? <p className="receipt-line">{settings.email}</p> : null}
      </header>

      <div className="receipt-rule" aria-hidden="true" />

      <dl className="receipt-meta">
        <div>
          <dt>Reçu</dt>
          <dd className="mono">{sale.receiptNumber}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>{formatDateTime(sale.createdAt)}</dd>
        </div>
        <div>
          <dt>Vendeur</dt>
          <dd>{sale.userName}</dd>
        </div>
        {sale.customerName ? (
          <div>
            <dt>Client</dt>
            <dd>{sale.customerName}</dd>
          </div>
        ) : null}
      </dl>

      <div className="receipt-rule" aria-hidden="true" />

      <ul className="receipt-items">
        {sale.items.map((item) => (
          <li key={item.productId} className="receipt-item">
            <p className="receipt-item-name">{productDisplayName(item)}</p>
            <div className="receipt-item-row">
              <span>
                {formatQuantity(item.quantity)} {item.unit} × {formatMoney(item.unitPrice, currency)}
              </span>
              <span>{formatMoney(item.lineTotal, currency)}</span>
            </div>
            {item.lineDiscountAmount > 0 ? (
              <div className="receipt-item-row receipt-item-discount">
                <span>Remise</span>
                <span>−{formatMoney(item.lineDiscountAmount, currency)}</span>
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      <div className="receipt-rule" aria-hidden="true" />

      <dl className="receipt-totals">
        <div>
          <dt>Sous-total</dt>
          <dd>{formatMoney(sale.subtotal, currency)}</dd>
        </div>
        {sale.discountAmount > 0 ? (
          <div>
            <dt>Remise{sale.discountType === 'percent' ? ` (${formatQuantity(sale.discountValue)} %)` : ''}</dt>
            <dd>−{formatMoney(sale.discountAmount, currency)}</dd>
          </div>
        ) : null}
        <div className="receipt-total">
          <dt>Total</dt>
          <dd>{formatMoney(sale.total, currency)}</dd>
        </div>
        <div>
          <dt>Paiement</dt>
          <dd>{PAYMENT_METHOD_LABELS[sale.paymentMethod]}</dd>
        </div>
        <div>
          <dt>Montant reçu</dt>
          <dd>{formatMoney(sale.amountPaid, currency)}</dd>
        </div>
        {sale.changeGiven > 0 ? (
          <div>
            <dt>Monnaie rendue</dt>
            <dd>{formatMoney(sale.changeGiven, currency)}</dd>
          </div>
        ) : null}
        {sale.pointsEarned > 0 ? (
          <div>
            <dt>Points de fidélité</dt>
            <dd>+{sale.pointsEarned}</dd>
          </div>
        ) : null}
      </dl>

      {sale.note ? <p className="receipt-note">Note : {sale.note}</p> : null}

      <div className="receipt-rule" aria-hidden="true" />

      <footer className="receipt-foot">
        {settings.receiptFooter ? <p>{settings.receiptFooter}</p> : null}
        <p className="receipt-generated">Reçu généré par StockFacile</p>
      </footer>
    </article>
  );
}
