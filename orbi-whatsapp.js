// orbi-whatsapp.js - The link between real messages and Orbi's phone.
// Nothing is drawn here. orbi-props.js draws the phone and the bubbles and runs the reactions.
// Test from the DevTools console: window.orbiReceiveWhatsApp('Mom', 'Call me!')
window.orbiReceiveWhatsApp = (sender, text) => {
    if (!window.orbiProps || !window.orbiProps.receive) {
        console.warn('[Orbi] WhatsApp: the props are not ready yet, the message was dropped.');
        return;
    }
    window.orbiProps.receive(sender, text);
};
console.log("WhatsApp link online. Trigger with: window.orbiReceiveWhatsApp('Mom', 'Call me!')");