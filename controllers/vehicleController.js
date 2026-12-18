const Vehicle = require('../models/Vehicle');

const uploadVehiclePhoto = async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'A JPG or PNG car photo is required.' });
    if (!['image/jpeg', 'image/png'].includes(req.file.mimetype)) {
      return res.status(400).json({ message: 'Car photos must be JPG or PNG images.' });
    }

    const privateKey = process.env.IMAGEKIT_PRIVATE_KEY;
    if (!privateKey) {
      return res.status(503).json({ message: 'ImageKit is not configured. Add IMAGEKIT_PRIVATE_KEY to the backend environment.' });
    }

    const form = new FormData();
    form.append('file', new Blob([req.file.buffer], { type: req.file.mimetype }), req.file.originalname);
    form.append('fileName', `vehicle-${req.user.id}-${Date.now()}`);
    form.append('folder', '/parkping/vehicles');

    const response = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${privateKey}:`).toString('base64')}` },
      body: form,
    });
    const result = await response.json();
    if (!response.ok || typeof result.url !== 'string') {
      const error = new Error(result.message || 'ImageKit could not upload the car photo.');
      error.status = response.status >= 400 && response.status < 500 ? 502 : 503;
      throw error;
    }

    res.status(201).json({ photo: result.url });
  } catch (error) {
    next(error);
  }
};

const createVehicle = async (req, res, next) => {
  try {
    const { make, model, color, registrationNumber, photo } = req.body || {};
    if (![make, model, color, registrationNumber, photo].every((value) => typeof value === 'string' && value.trim())) {
      return res.status(400).json({ message: 'Car name, registration number, model, color, and photo are required.' });
    }
    if (!/^https:\/\/ik\.imagekit\.io\//i.test(photo)) {
      return res.status(400).json({ message: 'Upload the car photo using ImageKit before saving the vehicle.' });
    }

    const vehicle = await Vehicle.create({
      owner: req.user.id,
      make: make.trim(),
      model: model.trim(),
      color: color.trim(),
      registrationNumber: registrationNumber.trim(),
      photo,
    });
    res.status(201).json(vehicle);
  } catch (err) { next(err); }
};

const listVehicles = async (req, res, next) => {
  try { res.json(await Vehicle.find({ owner: req.user.id })); } catch (err) { next(err); }
};

module.exports = { createVehicle, listVehicles, uploadVehiclePhoto };
