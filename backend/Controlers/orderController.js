// controllers/orderController.js
const mongoose = require("mongoose");
const Order = require("../Model/orderModel");
const Payment = require("../Model/paymentModel");
const Product = require("../Model/ProductModel");
const UserActivity = require("../Model/UserActivityModel");

const recordActivity = async ({
  userId,
  type,
  description,
  metadata,
  actorId,
  request,
}) => {
  try {
    if (mongoose.connection.readyState !== 1) return;
    if (!userId || !type) return;
    const payload = {
      user: userId,
      type,
      description,
      metadata: metadata || {},
    };
    if (actorId) payload.actor = actorId;
    if (request) {
      payload.ip = request.ip || request.headers["x-forwarded-for"] || request.connection?.remoteAddress;
      payload.userAgent = request.headers?.["user-agent"];
    }
    await UserActivity.create(payload);
  } catch (err) {
    console.error("recordActivity error:", err.message || err);
  }
};

/* ------------------- Get all orders ------------------- */
const getAllOrders = async (req, res) => {
  try {
    const role = String(req.user?.role || "").toLowerCase();
    const ownsOnly = ["user", "customer"].includes(role);

    const filter = ownsOnly ? { userId: req.user._id } : {};

    const orders = await Order.find(filter).sort({ createdAt: -1 }).lean();

    if (orders.length === 0) {
      return res.status(200).json({ orders: [] });
    }

    const orderIds = orders.map((order) => order._id);
    const paymentFilter = { orderId: { $in: orderIds } };
    if (ownsOnly) {
      paymentFilter.userId = req.user._id;
    }

    const payments = await Payment.find(paymentFilter).sort({ createdAt: -1 }).lean();
    const paymentMap = new Map();

    const scoreStatus = (status = "") => {
      const normalized = String(status).toLowerCase();
      if (normalized === "paid") return 3;
      if (normalized === "requires_action") return 2;
      if (normalized === "pending") return 1;
      return 0;
    };

    for (const payment of payments) {
      const key = payment.orderId?.toString();
      if (!key) continue;
      const existing = paymentMap.get(key);
      if (!existing) {
        paymentMap.set(key, payment);
        continue;
      }

      const nextScore = scoreStatus(payment.paymentStatus);
      const currentScore = scoreStatus(existing.paymentStatus);
      if (
        nextScore > currentScore ||
        (nextScore === currentScore && new Date(payment.updatedAt) > new Date(existing.updatedAt))
      ) {
        paymentMap.set(key, payment);
      }
    }

    const enrichedOrders = orders.map((order) => {
      const payment = paymentMap.get(order._id.toString());
      if (!payment) return order;

      const paymentStatus = payment.paymentStatus || "pending";
      const normalizedStatus = String(paymentStatus).toLowerCase();
      const isPaid = normalizedStatus === "paid";
      const computedReceiptUrl = isPaid ? payment.receiptUrl || payment.slipUrl || null : null;

      return {
        ...order,
        paymentInfo: {
          paymentId: payment.paymentId || payment._id?.toString(),
          method: payment.method,
          paymentStatus,
          amount: payment.amount,
          currency: payment.currency,
          receiptUrl: computedReceiptUrl,
          slipUrl: payment.slipUrl || null,
          cardBrand: payment.cardBrand || null,
          cardLast4: payment.cardLast4 || null,
          updatedAt: payment.updatedAt,
        },
      };
    });

    // ✅ Always 200; return empty array instead of 404
    return res.status(200).json({ orders: enrichedOrders });
  } catch (err) {
    console.error("❌ getAllOrders error:", err);
    res.status(500).json({ message: "Error fetching orders", error: err.message });
  }
};

/* ------------------- Add a new order ------------------- */
const addOrders = async (req, res) => {
  const { contact, items, paymentMethod } = req.body;

  const productRequests = new Map();
  const productAdjustments = [];
  const adjustedProducts = [];

  try {
    if (!contact || !items || items.length === 0 || !paymentMethod) {
      return res.status(400).json({ message: "All fields are required" });
    }

    for (const item of items) {
      const rawId = item?.productId || item?._id;
      const pid = String(rawId || "").trim();

      if (!pid || !mongoose.Types.ObjectId.isValid(pid)) {
        throw new Error(
          `Invalid productId for item "${item?.productName || item?.name || "Unknown"}"`
        );
      }

      const quantity = Number(item?.quantity);
      if (!Number.isInteger(quantity) || quantity <= 0) {
        throw new Error(
          `Invalid quantity for item "${item?.productName || item?.name || "Unknown"}"`
        );
      }

      const current = productRequests.get(pid) || 0;
      productRequests.set(pid, current + quantity);
    }

    if (productRequests.size === 0) {
      return res.status(400).json({ message: "At least one valid product is required" });
    }

    const sanitizedItems = [];
    let totalAmount = 0;

    for (const [productId, quantity] of productRequests.entries()) {
      const product = await Product.findById(productId);
      if (!product) {
        throw new Error("One or more products in your cart are no longer available");
      }

      if (product.stockAmount < quantity) {
        throw new Error(
          `Only ${product.stockAmount} item(s) of ${product.name} left in stock`
        );
      }

      sanitizedItems.push({
        productId: product._id,
        productName: product.name,
        price: product.price,
        quantity,
      });

      totalAmount += Number(product.price || 0) * quantity;
      productAdjustments.push({ product, quantity });
    }

    for (const { product, quantity } of productAdjustments) {
      product.stockAmount = Math.max(0, product.stockAmount - quantity);
      product.inStock = product.stockAmount > 0;
      await product.save();
      adjustedProducts.push({ product, quantity });
    }

    const newOrder = new Order({
      userId: req.user._id,
      contact,
      items: sanitizedItems,
      paymentMethod,
      totalAmount,
    });

    await newOrder.save();

    await recordActivity({
      userId: req.user._id,
      type: "custom",
      description: `Placed order #${newOrder._id} (${sanitizedItems.length} items, ${paymentMethod})`,
      metadata: {
        orderId: newOrder._id.toString(),
        paymentMethod,
        totalAmount,
        itemCount: sanitizedItems.length,
      },
      actorId: req.user._id,
      request: req,
    });

    res.status(201).json({
      message: "Order placed successfully",
      order: newOrder,
    });
  } catch (err) {
    console.error("❌ addOrders error:", err);

    if (adjustedProducts.length) {
      try {
        await Promise.all(
          adjustedProducts.map(async ({ product, quantity }) => {
            product.stockAmount += quantity;
            product.inStock = product.stockAmount > 0;
            await product.save();
          })
        );
      } catch (rollbackErr) {
        console.error("❌ Failed to rollback stock adjustment:", rollbackErr);
      }
    }

    const statusCode =
      err.message && err.message.toLowerCase().includes("stock") ? 409 : 500;
    res.status(statusCode).json({ message: "Unable to add order", error: err.message });
  }
};

/* ------------------- Get order by ID ------------------- */
const getOrderById = async (req, res) => {
  const { id } = req.params;

  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid order id" });
    }

    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: "Order not found" });

    if (
      (req.user.role || "").toLowerCase() === "user" &&
      order.userId.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ message: "Forbidden: not your order" });
    }

    res.status(200).json({ order });
  } catch (err) {
    console.error("❌ getOrderById error:", err);
    res.status(500).json({ message: "Error fetching order", error: err.message });
  }
};

/* ------------------- Update order ------------------- */
const updateOrder = async (req, res) => {
  const { id } = req.params;
  const { contact, items, paymentMethod, status } = req.body;

  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid order id" });
    }

    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: "Order not found" });

    if (
      (req.user.role || "").toLowerCase() === "user" &&
      order.userId.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ message: "Forbidden: not your order" });
    }

    order.contact = contact ?? order.contact;
    order.paymentMethod = paymentMethod ?? order.paymentMethod;
    order.status = status ?? order.status;

    if (items && items.length > 0) {
      order.items = items.map((item) => {
        const rawId = item.productId || item._id;
        const pid = String(rawId || "").trim();
        if (!pid || !mongoose.Types.ObjectId.isValid(pid)) {
          throw new Error(
            `Invalid productId for item "${item.productName || item.name || "Unknown"}"`
          );
        }
        return {
          productId: pid,
          productName: item.productName || item.name || "Unknown Product",
          price: Number(item.price || 0),
          quantity: Number(item.quantity || 1),
        };
      });

      order.totalAmount = order.items.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
      );
    }

    await order.save();
    res.status(200).json({ message: "Order updated successfully", order });
  } catch (err) {
    console.error("❌ updateOrder error:", err);
    res.status(500).json({ message: "Error updating order", error: err.message });
  }
};

/* ------------------- Delete order ------------------- */
const deleteOrder = async (req, res) => {
  const { id } = req.params;

  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid order id" });
    }

    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: "Order not found" });

    if (
      (req.user.role || "").toLowerCase() === "user" &&
      order.userId.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ message: "Forbidden: not your order" });
    }

    await order.deleteOne();
    res.status(200).json({ message: "Order deleted successfully" });
  } catch (err) {
    console.error("❌ deleteOrder error:", err);
    res.status(500).json({ message: "Error deleting order", error: err.message });
  }
};

module.exports = {
  getAllOrders,
  addOrders,
  getOrderById,
  updateOrder,
  deleteOrder,
};
