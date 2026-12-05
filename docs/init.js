SwaggerUIBundle({
  url: './openapi.json',
  dom_id: '#swagger-ui',
  deepLinking: true,
  validatorUrl: null,
  requestInterceptor(request) {
    if (new URL(request.url, document.baseURI).origin === 'http://127.0.0.1:3000') {
      request.targetAddressSpace = 'loopback';
    }
    return request;
  },
});
