import React, { useContext } from "react";
import "./AdminCart.css";
import { useNavigate } from "react-router-dom";
import { formatLKR } from "../../../utils/currency";
import { AdminCartContext } from "./AdminCartContext";

function AdminCart() {
  const { cartItems, removeFromCart, updateQuantity } = useContext(AdminCartContext);
  const navigate = useNavigate();

  const handleIncrease = (productId) => {
    const item = cartItems.find((i) => i.productId === productId);
    if (!item) return;
    const nextQty = Number(item.quantity ?? 0) + 1;
    updateQuantity(productId, nextQty);
  };

  const handleDecrease = (productId) => {
    const item = cartItems.find((i) => i.productId === productId);
    if (!item) return;
    const currentQty = Number(item.quantity ?? 0);
    if (currentQty > 1) updateQuantity(productId, currentQty - 1);
  };

  const handleInputChange = (productId, value) => {
    const qty = parseInt(value) || 1;
    updateQuantity(productId, qty);
  };

  const handleSingleCheckout = (item) => {
    const unitPrice = Number(item?.price ?? 0);
    const qty = Number(item?.quantity ?? 0) || 1;

    const normalized = {
      productId: item.productId || item.id,
      name: item.name,
      price: unitPrice,
      quantity: qty,
      img: item.img,
      supplierId: item.supplierId,
    };

    if (!normalized.supplierId) {
      alert("Supplier reference missing. Remove and re-add this product.");
      return;
    }

    navigate("/AdminCheckout", {
      state: {
        items: [normalized],
        total: normalized.price * normalized.quantity,
        checkoutMode: "single",
        cartProductIds: [normalized.productId],
      },
    });
  };

  const subtotal = cartItems.reduce((acc, item) => {
    const price = Number(item?.price ?? 0);
    const qty = Number(item?.quantity ?? 0);
    if (!Number.isFinite(price) || !Number.isFinite(qty)) return acc;
    return acc + price * qty;
  }, 0);

  const handlePlaceOrder = () => {
    if (cartItems.length === 0) {
      alert("No items in the cart to place order!");
      return;
    }

    // Normalize items
    const orderItems = cartItems.map((item) => ({
      productId: item.productId || item.id,
      name: item.name,
      price: Number(item?.price ?? 0),
      quantity: Number(item?.quantity ?? 0) || 1,
      img: item.img,
      supplierId: item.supplierId, // 👈 must be here
    }));

    console.log("🛒 Cart Items before checkout:", cartItems);
    console.log("🛒 Normalized OrderItems to send:", orderItems);

    // Extra safeguard: check missing supplierIds
    const missing = orderItems.filter((i) => !i.supplierId);
    if (missing.length > 0) {
      console.error("❌ Missing supplierId in:", missing);
      alert("Some items are missing supplierId. Please re-add products to cart.");
      return;
    }

    navigate("/AdminCheckout", {
      state: {
        items: orderItems,
        total: subtotal,
      },
    });
  };


  return (
    <div className="admin-cart-page">
      <div className="cart-container">
        <h2>Admin Supplier Cart</h2>

        {cartItems.length === 0 ? (
          <div className="cart-empty">
            <div className="cart-empty__icon" aria-hidden="true">🛒</div>
            <h3>No supplier items yet</h3>
            <p className="muted">Browse supplier listings and add products you want to restock.</p>
            <button type="button" className="btn btn-secondary" onClick={() => navigate(-1)}>
              Back to supplier products
            </button>
          </div>
        ) : (
          <div className="cart-layout">
            <section className="cart-items-grid">
              {cartItems.map((item, index) => {
                const price = Number(item?.price ?? 0);
                const quantity = Number(item?.quantity ?? 0) || 1;
                const lineTotal = Number.isFinite(price * quantity) ? price * quantity : 0;
                return (
                  <article
                    className="cart-item"
                    key={item.productId || `${index}-${item?.name || "item"}`}
                  >
                    <figure className="cart-item__media">
                      <img
                        src={
                          item.img?.startsWith("http")
                            ? item.img
                            : item.img
                            ? `http://localhost:5000${item.img}`
                            : "https://via.placeholder.com/260x180?text=Product"
                        }
                        alt={item.name}
                      />
                      <figcaption className="muted">Supplier SKU: {item.productId}</figcaption>
                    </figure>
                    <div className="cart-item__body">
                      <header className="cart-item__header">
                        <h3>{item.name}</h3>
                        <span className="cart-item__price">{formatLKR(price)} per unit</span>
                      </header>
                      <p className="cart-item__total">
                        Line total <span>{formatLKR(lineTotal)}</span>
                      </p>
                      <div className="cart-item__controls">
                        <div className="quantity" aria-label="Adjust quantity">
                          <button onClick={() => handleDecrease(item.productId)} aria-label="Decrease quantity">
                            −
                          </button>
                          <input
                            type="number"
                            value={quantity}
                            onChange={(e) => handleInputChange(item.productId, e.target.value)}
                            min="1"
                          />
                          <button onClick={() => handleIncrease(item.productId)} aria-label="Increase quantity">
                            +
                          </button>
                        </div>
                        <div className="cart-item__actions">
                          <button
                            className="purchase"
                            onClick={() => handleSingleCheckout(item)}
                            disabled={!item.supplierId}
                          >
                            Make purchase
                          </button>
                          <button className="remove" onClick={() => removeFromCart(item.productId)}>
                            Remove
                          </button>
                        </div>
                      </div>
                      {!item.supplierId && (
                        <p className="helper-text">Supplier reference missing. Remove and re-add this product.</p>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>

            <aside className="cart-summary">
              <div className="cart-summary__header">
                <h3>Purchase summary</h3>
                <p className="muted">Review quantities and finish checkout when you're ready.</p>
              </div>
              <div className="cart-summary__line">
                <span>Subtotal</span>
                <span>{formatLKR(subtotal)}</span>
              </div>
              <div className="cart-summary__line cart-summary__line--total">
                <span>Total payable</span>
                <span>{formatLKR(subtotal)}</span>
              </div>
              <button className="place-order" onClick={handlePlaceOrder}>
                Proceed to checkout
              </button>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}

export default AdminCart;
