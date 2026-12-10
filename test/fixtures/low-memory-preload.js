'use strict';

// Loaded into a child process with NODE_OPTIONS=--require, so the generator's own
// guard sees 1.00 GB free and stops. The guard reads os.freemem through the module.

require('node:os').freemem = () => 1.0e9;
