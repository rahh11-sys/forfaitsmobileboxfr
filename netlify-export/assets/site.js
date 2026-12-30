const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.site-nav');

if (menuButton && navigation) {
  const dropdowns = Array.from(navigation.querySelectorAll('details'));
  const mobile = window.matchMedia('(max-width: 1099px)');

  const closeDropdowns = (exception) => {
    dropdowns.forEach((dropdown) => {
      if (dropdown !== exception) dropdown.open = false;
    });
  };

  const setMenu = (expanded) => {
    menuButton.setAttribute('aria-expanded', String(expanded));
    if (!expanded) closeDropdowns();
  };

  menuButton.hidden = false;
  menuButton.addEventListener('click', () => {
    setMenu(menuButton.getAttribute('aria-expanded') === 'false');
  });
  mobile.addEventListener('change', () => setMenu(false));

  dropdowns.forEach((dropdown) => {
    dropdown.addEventListener('toggle', () => {
      if (dropdown.open) closeDropdowns(dropdown);
    });
  });
  document.addEventListener('click', (event) => {
    if (!navigation.contains(event.target) && !menuButton.contains(event.target)) setMenu(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openDropdown = dropdowns.find((dropdown) => dropdown.open);
    if (openDropdown) {
      openDropdown.open = false;
      openDropdown.querySelector('summary').focus();
      return;
    }
    if (menuButton.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      menuButton.focus();
    }
  });
}

document.querySelectorAll('[data-preview-form]').forEach((form) => {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    form.querySelector('.form-status').textContent =
      'Saisie validée dans l’aperçu. Aucune demande n’a été envoyée.';
  });
  form.addEventListener('input', () => {
    form.querySelector('.form-status').textContent = '';
  });
  form.querySelector('button[type="submit"]').disabled = false;
});

const eligibilityForm = document.querySelector('#eligibility-form');

if (eligibilityForm) {
  const addressInput = eligibilityForm.elements.address;
  const button = eligibilityForm.querySelector('button');
  const results = document.querySelector('#eligibility-results');
  const status = document.querySelector('#eligibility-status');
  const matches = document.querySelector('#eligibility-matches');
  const fallback = document.querySelector('.eligibility-fallback');
  let request;

  addressInput.addEventListener('input', () => {
    request?.abort();
    request = null;
    button.disabled = false;
    addressInput.setCustomValidity('');
    results.hidden = true;
    matches.replaceChildren();
    status.textContent = '';
    fallback.hidden = true;
  });

  eligibilityForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const address = addressInput.value.trim();
    if (address.length < 6) {
      addressInput.setCustomValidity('Saisissez une adresse avec un numéro, une voie et une ville.');
      addressInput.reportValidity();
      return;
    }

    request?.abort();
    const controller = new AbortController();
    request = controller;
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    const endpoint = new URL('https://data.geopf.fr/geocodage/search');
    endpoint.search = new URLSearchParams({ q: address, index: 'address', limit: '5' });
    results.hidden = false;
    fallback.hidden = true;
    matches.replaceChildren();
    status.textContent = 'Recherche de votre adresse…';
    button.disabled = true;

    try {
      const response = await fetch(endpoint, {
        signal: controller.signal,
        referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error('Geocoder unavailable');
      const { features } = await response.json();
      if (request !== controller) return;

      const addresses = (features ?? []).filter((feature) => {
        const [longitude, latitude] = feature.geometry?.coordinates ?? [];
        return feature.properties?.type === 'housenumber' &&
          feature.properties.label && Number.isFinite(longitude) && Number.isFinite(latitude);
      });
      if (!addresses.length) {
        status.textContent = 'Adresse introuvable. Essayez avec le numéro, le code postal et la commune.';
        fallback.hidden = false;
        return;
      }

      addresses.forEach((feature) => {
        const [longitude, latitude] = feature.geometry.coordinates;
        const map = new URL('https://maconnexioninternet.arcep.fr/');
        map.search = new URLSearchParams({
          lat: latitude.toFixed(6),
          lng: longitude.toFixed(6),
          zoom: '18',
        });
        const link = document.createElement('a');
        link.href = map.href;
        link.rel = 'noreferrer';
        link.textContent = feature.properties.label;
        const item = document.createElement('li');
        item.append(link);
        matches.append(item);
      });
      status.textContent = 'Choisissez votre adresse, puis sélectionnez votre bâtiment sur la carte officielle de l’Arcep.';
    } catch {
      if (request !== controller) return;
      status.textContent = 'La recherche d’adresse est momentanément indisponible.';
      fallback.hidden = false;
    } finally {
      window.clearTimeout(timeout);
      if (request === controller) {
        request = null;
        button.disabled = false;
      }
    }
  });

  eligibilityForm.hidden = false;
  fallback.hidden = true;
}
