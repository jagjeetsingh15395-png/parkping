const express = require("express");
const { body } = require("express-validator");
const { register, login } = require("../controllers/authController");

const router = express.Router();

const email = body("email").isEmail().withMessage("Valid email is required");

router.post(
  "/register",
  [
    body("name").trim().notEmpty(),
    email,
    body("password").isLength({ min: 6 }),
  ],
  register,
);

router.post("/login", [email, body("password").notEmpty()], login);

module.exports = router;
