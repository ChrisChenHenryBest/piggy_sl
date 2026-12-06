Component({
  properties: {
    active: {
      type: Boolean,
      value: true
    }
  },

  data: {
    flakes: [
      { id: 1, left: 4, size: 8, opacity: 0.72, duration: 9.5, delay: -2.1, drift: 'a' },
      { id: 2, left: 10, size: 5, opacity: 0.48, duration: 12.2, delay: -7.4, drift: 'b' },
      { id: 3, left: 16, size: 10, opacity: 0.80, duration: 8.4, delay: -4.2, drift: 'a' },
      { id: 4, left: 22, size: 6, opacity: 0.52, duration: 11.4, delay: -1.3, drift: 'b' },
      { id: 5, left: 28, size: 12, opacity: 0.62, duration: 10.2, delay: -6.8, drift: 'a', soft: true },
      { id: 6, left: 33, size: 6, opacity: 0.75, duration: 8.9, delay: -3.5, drift: 'b' },
      { id: 7, left: 39, size: 9, opacity: 0.58, duration: 13.0, delay: -9.1, drift: 'a' },
      { id: 8, left: 45, size: 5, opacity: 0.45, duration: 11.8, delay: -5.0, drift: 'b' },
      { id: 9, left: 51, size: 11, opacity: 0.76, duration: 9.2, delay: -0.9, drift: 'a', soft: true },
      { id: 10, left: 57, size: 7, opacity: 0.64, duration: 10.6, delay: -7.9, drift: 'b' },
      { id: 11, left: 63, size: 5, opacity: 0.50, duration: 12.8, delay: -3.2, drift: 'a' },
      { id: 12, left: 69, size: 10, opacity: 0.78, duration: 8.6, delay: -6.1, drift: 'b' },
      { id: 13, left: 75, size: 6, opacity: 0.56, duration: 11.2, delay: -2.6, drift: 'a' },
      { id: 14, left: 81, size: 12, opacity: 0.60, duration: 13.6, delay: -10.2, drift: 'b', soft: true },
      { id: 15, left: 87, size: 8, opacity: 0.74, duration: 9.4, delay: -4.7, drift: 'a' },
      { id: 16, left: 93, size: 6, opacity: 0.50, duration: 12.0, delay: -8.3, drift: 'b' },
      { id: 17, left: 13, size: 7, opacity: 0.60, duration: 14.2, delay: -11.0, drift: 'a' },
      { id: 18, left: 26, size: 5, opacity: 0.44, duration: 10.8, delay: -5.6, drift: 'b' },
      { id: 19, left: 42, size: 8, opacity: 0.68, duration: 9.8, delay: -1.8, drift: 'a' },
      { id: 20, left: 59, size: 9, opacity: 0.55, duration: 13.2, delay: -7.0, drift: 'b', soft: true },
      { id: 21, left: 72, size: 5, opacity: 0.46, duration: 11.6, delay: -4.0, drift: 'a' },
      { id: 22, left: 84, size: 7, opacity: 0.66, duration: 10.0, delay: -8.9, drift: 'b' },
      { id: 23, left: 96, size: 8, opacity: 0.58, duration: 12.6, delay: -2.9, drift: 'a' },
      { id: 24, left: 7, size: 9, opacity: 0.52, duration: 13.8, delay: -6.4, drift: 'b', soft: true }
    ]
  }
});
