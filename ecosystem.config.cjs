module.exports = {
  apps: [
    {
      name: 'goolix-bot',
      script: 'index.js',
      node_args: '--expose-gc --max-old-space-size=80',
      max_memory_restart: '120M',
      pmx: false,
      autorestart: true,
      watch: false
    },
    {
      name: 'goolix-node',
      script: 'src/cluster/AudioNodeServer.js',
      // The node carries every room's voice: a memory restart here interrupts all of them.
      node_args: '--expose-gc --max-old-space-size=896',
      max_memory_restart: '950M',
      pmx: false,
      autorestart: true,
      watch: false
    }
  ]
};

