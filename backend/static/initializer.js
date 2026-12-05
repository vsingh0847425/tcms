window.addEventListener('load', () => {
  window.ui = SwaggerUIBundle({
    url: '/openapi.json', dom_id: '#swagger-ui', deepLinking: true,
    docExpansion: 'none', filter: true, persistAuthorization: false,
    validatorUrl: null, queryConfigEnabled: false,
    presets: [SwaggerUIBundle.presets.apis],
  });
});
